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
  ExportPacketPdfOutputSchema,
  ExportPacketPdfRequestSchema,
  GeneratePacketRequestSchema,
  GetCoverageSummaryRequestSchema,
  GetPacketRequestSchema,
  IssuePacketRequestSchema,
  ListCoverageGapsOutputSchema,
  ListCoverageGapsRequestSchema,
  ListPacketsOutputSchema,
  ListPacketsRequestSchema,
  PacketDocumentOutputSchema,
  ResolveCoverageGapOutputSchema,
  ResolveCoverageGapRequestSchema,
  type CalculateCoverageOutput,
  type CoverageSummaryOutput,
  type ExportPacketPdfOutput,
  type ListCoverageGapsOutput,
  type ListPacketsOutput,
  type PacketDocumentOutput,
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
  async function authorizeChangeAccess(ctx: RequestContext, changeId: string): Promise<string> {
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
    return changeResult.value.id;
  }

  return {
    async getCoverageSummary(req: ResolverRequest): Promise<CoverageSummaryOutput> {
      const parsed = GetCoverageSummaryRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'getCoverageSummary',
      });

      const canonicalChangeId = await authorizeChangeAccess(ctx, parsed.changeId);

      const result = await deps.coverageService.getCoverageSummary({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        changeId: canonicalChangeId,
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

      const canonicalChangeId = await authorizeChangeAccess(ctx, parsed.changeId);

      const { idempotencyKey, ...calcInput } = parsed;

      const executeCalc = async (): Promise<CalculateCoverageOutput> => {
        const result = await deps.coverageService.calculateCoverageForChange({
          cloudId: ctx.cloudId,
          accountId: ctx.accountId,
          correlationId: ctx.correlationId,
          ...calcInput,
          changeId: canonicalChangeId,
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

      const canonicalChangeId = await authorizeChangeAccess(ctx, parsed.changeId);

      const result = await deps.coverageService.listCoverageGaps({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        ...parsed,
        changeId: canonicalChangeId,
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

      const canonicalChangeId = await authorizeChangeAccess(ctx, parsed.changeId);

      const { idempotencyKey, ...resolveInput } = parsed;

      const executeResolve = async (): Promise<ResolveCoverageGapOutput> => {
        const result = await deps.coverageService.resolveCoverageGap({
          cloudId: ctx.cloudId,
          accountId: ctx.accountId,
          correlationId: ctx.correlationId,
          ...resolveInput,
          changeId: canonicalChangeId,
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

    async generatePacket(req: ResolverRequest): Promise<PacketDocumentOutput> {
      const parsed = GeneratePacketRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'generatePacket',
      });

      const canonicalChangeId = await authorizeChangeAccess(ctx, parsed.changeId);

      const { idempotencyKey, ...genInput } = parsed;

      const executeGenerate = async (): Promise<PacketDocumentOutput> => {
        const result = await deps.coverageService.generatePacket({
          cloudId: ctx.cloudId,
          accountId: ctx.accountId,
          correlationId: ctx.correlationId,
          ...genInput,
          changeId: canonicalChangeId,
        });
        if (!result.ok) {
          throw mapServiceErrorToAppError(result.error);
        }
        return PacketDocumentOutputSchema.parse(result.value);
      };

      if (deps.idempotencyStore) {
        const { replayed, result } = await executeIdempotent({
          store: deps.idempotencyStore,
          scope: `${ctx.cloudId}:generatePacket`,
          key: idempotencyKey,
          payload: genInput,
          fn: executeGenerate,
        });
        logger.info('CCB packet generated', {
          replayed,
          changeId: parsed.changeId,
          packetId: result.packet.id,
          version: result.packet.version,
        });
        return result;
      }

      const result = await executeGenerate();
      logger.info('CCB packet generated', {
        replayed: false,
        changeId: parsed.changeId,
        packetId: result.packet.id,
        version: result.packet.version,
      });
      return result;
    },

    async getPacket(req: ResolverRequest): Promise<PacketDocumentOutput> {
      const parsed = GetPacketRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      const canonicalChangeId = await authorizeChangeAccess(ctx, parsed.changeId);

      const result = await deps.coverageService.getPacket({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        ...parsed,
        changeId: canonicalChangeId,
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }
      return PacketDocumentOutputSchema.parse(result.value);
    },

    async listPackets(req: ResolverRequest): Promise<ListPacketsOutput> {
      const parsed = ListPacketsRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      const canonicalChangeId = await authorizeChangeAccess(ctx, parsed.changeId);

      const result = await deps.coverageService.listPackets({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        changeId: canonicalChangeId,
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }
      return ListPacketsOutputSchema.parse({ items: result.value });
    },

    async issuePacket(req: ResolverRequest): Promise<PacketDocumentOutput> {
      const parsed = IssuePacketRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'issuePacket',
      });

      const canonicalChangeId = await authorizeChangeAccess(ctx, parsed.changeId);

      const { idempotencyKey, ...issueInput } = parsed;

      const executeIssue = async (): Promise<PacketDocumentOutput> => {
        const result = await deps.coverageService.issuePacket({
          cloudId: ctx.cloudId,
          accountId: ctx.accountId,
          correlationId: ctx.correlationId,
          ...issueInput,
          changeId: canonicalChangeId,
        });
        if (!result.ok) {
          throw mapServiceErrorToAppError(result.error);
        }
        return PacketDocumentOutputSchema.parse(result.value);
      };

      if (deps.idempotencyStore) {
        const { replayed, result } = await executeIdempotent({
          store: deps.idempotencyStore,
          scope: `${ctx.cloudId}:issuePacket`,
          key: idempotencyKey,
          payload: issueInput,
          fn: executeIssue,
        });
        logger.info('CCB packet issued', {
          replayed,
          changeId: parsed.changeId,
          packetId: result.packet.id,
          version: result.packet.version,
        });
        return result;
      }

      const result = await executeIssue();
      logger.info('CCB packet issued', {
        replayed: false,
        changeId: parsed.changeId,
        packetId: result.packet.id,
        version: result.packet.version,
      });
      return result;
    },

    async exportPacketPdf(req: ResolverRequest): Promise<ExportPacketPdfOutput> {
      const parsed = ExportPacketPdfRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'exportPacketPdf',
      });

      const canonicalChangeId = await authorizeChangeAccess(ctx, parsed.changeId);

      const result = await deps.coverageService.exportPacketPdf({
        cloudId: ctx.cloudId,
        accountId: ctx.accountId,
        correlationId: ctx.correlationId,
        ...parsed,
        changeId: canonicalChangeId,
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }

      const validated = ExportPacketPdfOutputSchema.parse(result.value);
      logger.info('CCB packet PDF exported', {
        changeId: parsed.changeId,
        packetId: validated.packetId,
        version: validated.version,
        byteLength: validated.byteLength,
      });
      return validated;
    },
  };
}
