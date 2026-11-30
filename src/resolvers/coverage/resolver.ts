import type { ChangeImpactService } from '../../services/change-impact';
import type { CoveragePacketService, ServiceError } from '../../services/coverage-packet';
import type { ResolverRequest } from '../health/resolver';
import { extractRequestContext, type RequestContext } from '../lib/context';
import { AppError, ERROR_CODES } from '../lib/errors';
import { executeIdempotent, type IdempotencyStore } from '../lib/idempotency';
import { createLogger } from '../lib/logger';
import {
  CalculateCoverageOutputSchema,
  CalculateCoverageRequestSchema,
  CoverageSummaryOutputSchema,
  GetCoverageSummaryRequestSchema,
  ListCoverageGapsOutputSchema,
  ListCoverageGapsRequestSchema,
  ResolveCoverageGapOutputSchema,
  ResolveCoverageGapRequestSchema,
  type CalculateCoverageOutput,
  type CoverageSummaryOutput,
  type ListCoverageGapsOutput,
  type ResolveCoverageGapOutput,
} from './schema';

export interface CoverageAuthorizationPort {
  canAccessProject(ctx: RequestContext, projectId: string): Promise<boolean>;
}

export interface CoverageResolverDependencies {
  coverageService: CoveragePacketService;
  changeImpactService: Pick<ChangeImpactService, 'getChange'>;
  auth: CoverageAuthorizationPort;
  idempotencyStore?: IdempotencyStore;
}

function mapServiceErrorToAppError(error: ServiceError): AppError {
  switch (error.code) {
    case 'VALIDATION_ERROR':
      return new AppError(ERROR_CODES.VALIDATION_ERROR, error.message, {
        details: error.details,
      });
    case 'FORBIDDEN':
      return new AppError(ERROR_CODES.FORBIDDEN, error.message);
    case 'NOT_FOUND':
      return new AppError(ERROR_CODES.NOT_FOUND, error.message);
    case 'CONFLICT':
      return new AppError(ERROR_CODES.CONFLICT, error.message);
    case 'RATE_LIMITED':
      return new AppError(ERROR_CODES.RATE_LIMITED, error.message, { retryable: true });
    case 'DEPENDENCY_UNAVAILABLE':
      return new AppError(ERROR_CODES.DEPENDENCY_UNAVAILABLE, error.message);
    case 'INTERNAL_ERROR':
    default:
      return new AppError(ERROR_CODES.INTERNAL_ERROR, error.message);
  }
}

/**
 * Resolvers for coverage calculation, coverage summary, gap listing, and gap resolution.
 * Specs: FEAT-003, NFR-006, NFR-017, NFR-020, NFR-024, NFR-034.
 */
export function createCoverageResolvers(deps: CoverageResolverDependencies) {
  async function authorizeChangeAccess(ctx: RequestContext, changeId: string): Promise<void> {
    const changeResult = await deps.changeImpactService.getChange({
      cloudId: ctx.cloudId,
      correlationId: ctx.correlationId,
      changeId,
    });
    if (!changeResult.ok) {
      throw mapServiceErrorToAppError(changeResult.error);
    }

    const allowed = await deps.auth.canAccessProject(ctx, changeResult.value.projectId);
    if (!allowed) {
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        'You do not have permission to access this change project.',
      );
    }
  }

  return {
    async getCoverageSummary(req: ResolverRequest): Promise<CoverageSummaryOutput> {
      const parsed = GetCoverageSummaryRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'getCoverageSummary',
      });

      await authorizeChangeAccess(ctx, parsed.changeId);

      const result = await deps.coverageService.getCoverageSummary({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        changeId: parsed.changeId,
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }

      const validated = CoverageSummaryOutputSchema.parse(result.value);
      logger.info('Coverage summary returned', {
        changeId: parsed.changeId,
        coveragePercent: validated.coveragePercent,
        openGapCount: validated.openGapCount,
      });
      return validated;
    },

    async calculateCoverage(req: ResolverRequest): Promise<CalculateCoverageOutput> {
      const parsed = CalculateCoverageRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'calculateCoverage',
      });

      await authorizeChangeAccess(ctx, parsed.changeId);

      const { idempotencyKey, ...calcInput } = parsed;

      const executeCalc = async (): Promise<CalculateCoverageOutput> => {
        const result = await deps.coverageService.calculateCoverageForChange({
          cloudId: ctx.cloudId,
          accountId: ctx.accountId,
          correlationId: ctx.correlationId,
          ...calcInput,
        });
        if (!result.ok) {
          throw mapServiceErrorToAppError(result.error);
        }
        return CalculateCoverageOutputSchema.parse(result.value);
      };

      if (deps.idempotencyStore) {
        const { replayed, result } = await executeIdempotent({
          store: deps.idempotencyStore,
          scope: `${ctx.cloudId}:calculateCoverage`,
          key: idempotencyKey,
          payload: calcInput,
          fn: executeCalc,
        });
        logger.info('Coverage calculated', {
          replayed,
          changeId: parsed.changeId,
          runId: result.runId,
        });
        return result;
      }

      const result = await executeCalc();
      logger.info('Coverage calculated', {
        replayed: false,
        changeId: parsed.changeId,
        runId: result.runId,
      });
      return result;
    },

    async listCoverageGaps(req: ResolverRequest): Promise<ListCoverageGapsOutput> {
      const parsed = ListCoverageGapsRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      await authorizeChangeAccess(ctx, parsed.changeId);

      const result = await deps.coverageService.listCoverageGaps({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        ...parsed,
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }

      return ListCoverageGapsOutputSchema.parse(result.value);
    },

    async resolveCoverageGap(req: ResolverRequest): Promise<ResolveCoverageGapOutput> {
      const parsed = ResolveCoverageGapRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'resolveCoverageGap',
      });

      await authorizeChangeAccess(ctx, parsed.changeId);

      const { idempotencyKey, ...resolveInput } = parsed;

      const executeResolve = async (): Promise<ResolveCoverageGapOutput> => {
        const result = await deps.coverageService.resolveCoverageGap({
          cloudId: ctx.cloudId,
          accountId: ctx.accountId,
          correlationId: ctx.correlationId,
          ...resolveInput,
        });
        if (!result.ok) {
          throw mapServiceErrorToAppError(result.error);
        }
        return ResolveCoverageGapOutputSchema.parse(result.value);
      };

      if (deps.idempotencyStore) {
        const { replayed, result } = await executeIdempotent({
          store: deps.idempotencyStore,
          scope: `${ctx.cloudId}:resolveCoverageGap`,
          key: idempotencyKey,
          payload: resolveInput,
          fn: executeResolve,
        });
        logger.info('Coverage gap resolved', {
          replayed,
          changeId: parsed.changeId,
          gapId: parsed.gapId,
          status: result.gap.status,
        });
        return result;
      }

      const result = await executeResolve();
      logger.info('Coverage gap resolved', {
        replayed: false,
        changeId: parsed.changeId,
        gapId: parsed.gapId,
        status: result.gap.status,
      });
      return result;
    },
  };
}
