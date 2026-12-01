import type { ApprovalAuditService, ServiceError } from '../../services/approval-audit';
import type {
  ChangeImpactService,
  ServiceError as ChangeImpactServiceError,
} from '../../services/change-impact';
import type { ResolverRequest } from '../health/resolver';
import { extractRequestContext, type RequestContext } from '../lib/context';
import { AppError, ERROR_CODES } from '../lib/errors';
import { executeIdempotent, type IdempotencyStore } from '../lib/idempotency';
import { createLogger } from '../lib/logger';
import {
  ExportAuditCsvOutputSchema,
  ExportAuditCsvRequestSchema,
  ListApprovalsOutputSchema,
  ListApprovalsRequestSchema,
  ListAuditEventsOutputSchema,
  ListAuditEventsRequestSchema,
  MutateApprovalAttemptRequestSchema,
  RecordApprovalOutputSchema,
  RecordApprovalRequestSchema,
  type ExportAuditCsvOutput,
  type ListApprovalsOutput,
  type ListAuditEventsOutput,
  type RecordApprovalOutput,
} from './schema';

export interface AuditAuthorizationPort {
  canAccessProject(ctx: RequestContext, projectId: string): Promise<boolean>;
  canAccessSiteAudit?(ctx: RequestContext): Promise<boolean>;
}

export interface AuditResolverDependencies {
  approvalAuditService: ApprovalAuditService;
  changeImpactService: Pick<ChangeImpactService, 'getChange'>;
  auth: AuditAuthorizationPort;
  idempotencyStore?: IdempotencyStore;
}

function mapServiceErrorToAppError(error: ServiceError | ChangeImpactServiceError): AppError {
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
    case 'AUDIT_UNAVAILABLE':
      return new AppError(ERROR_CODES.AUDIT_UNAVAILABLE, error.message, { retryable: true });
    case 'DEPENDENCY_UNAVAILABLE':
      return new AppError(ERROR_CODES.DEPENDENCY_UNAVAILABLE, error.message);
    case 'INTERNAL_ERROR':
    default:
      return new AppError(ERROR_CODES.INTERNAL_ERROR, error.message);
  }
}

/**
 * Resolvers for board approval decisions and the append-only audit trail.
 * Specs: FEAT-005, NFR-010, NFR-017, NFR-020, NFR-021, NFR-024, NFR-034.
 */
export function createAuditResolvers(deps: AuditResolverDependencies) {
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

  async function authorizeAuditScope(
    ctx: RequestContext,
    changeId?: string,
  ): Promise<string | undefined> {
    if (changeId) {
      return authorizeChangeAccess(ctx, changeId);
    }
    const allowed = deps.auth.canAccessSiteAudit
      ? await deps.auth.canAccessSiteAudit(ctx)
      : false;
    if (!allowed) {
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        'You do not have permission to access site-wide audit records.',
      );
    }
    return undefined;
  }

  return {
    async recordApproval(req: ResolverRequest): Promise<RecordApprovalOutput> {
      const parsed = RecordApprovalRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'recordApproval',
      });

      const canonicalChangeId = await authorizeChangeAccess(ctx, parsed.changeId);

      const { idempotencyKey, ...decisionInput } = parsed;

      const executeDecision = async (): Promise<RecordApprovalOutput> => {
        const result = await deps.approvalAuditService.recordApproval({
          cloudId: ctx.cloudId,
          actorId: ctx.accountId,
          correlationId: ctx.correlationId,
          ...decisionInput,
          changeId: canonicalChangeId,
        });
        if (!result.ok) {
          throw mapServiceErrorToAppError(result.error);
        }
        return RecordApprovalOutputSchema.parse(result.value);
      };

      if (deps.idempotencyStore) {
        const { replayed, result } = await executeIdempotent({
          store: deps.idempotencyStore,
          scope: `${ctx.cloudId}:${ctx.accountId}:recordApproval`,
          key: idempotencyKey,
          payload: decisionInput,
          fn: executeDecision,
        });
        logger.info('Board approval decision processed', {
          changeId: parsed.changeId,
          replayed,
          deduplicated: result.deduplicated,
        });
        return result;
      }

      const result = await executeDecision();
      logger.info('Board approval decision processed', {
        changeId: parsed.changeId,
        deduplicated: result.deduplicated,
      });
      return result;
    },

    async listApprovals(req: ResolverRequest): Promise<ListApprovalsOutput> {
      const parsed = ListApprovalsRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      const canonicalChangeId = await authorizeChangeAccess(ctx, parsed.changeId);

      const result = await deps.approvalAuditService.listApprovals({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        ...parsed,
        changeId: canonicalChangeId,
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }

      return ListApprovalsOutputSchema.parse(result.value);
    },

    async attemptEditApproval(req: ResolverRequest): Promise<never> {
      const parsed = MutateApprovalAttemptRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      const result = await deps.approvalAuditService.attemptEditApproval({
        cloudId: ctx.cloudId,
        actorId: ctx.accountId,
        correlationId: ctx.correlationId,
        ...parsed,
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        'Recorded approvals are immutable and cannot be edited.',
      );
    },

    async attemptDeleteApproval(req: ResolverRequest): Promise<never> {
      const parsed = MutateApprovalAttemptRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      const result = await deps.approvalAuditService.attemptDeleteApproval({
        cloudId: ctx.cloudId,
        actorId: ctx.accountId,
        correlationId: ctx.correlationId,
        ...parsed,
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        'Recorded approvals are immutable and cannot be deleted.',
      );
    },

    async listAuditEvents(req: ResolverRequest): Promise<ListAuditEventsOutput> {
      const parsed = ListAuditEventsRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      const canonicalChangeId = await authorizeAuditScope(ctx, parsed.changeId);

      const result = await deps.approvalAuditService.listAuditEvents({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        ...parsed,
        ...(canonicalChangeId ? { changeId: canonicalChangeId } : {}),
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }

      return ListAuditEventsOutputSchema.parse(result.value);
    },

    async exportAuditCsv(req: ResolverRequest): Promise<ExportAuditCsvOutput> {
      const parsed = ExportAuditCsvRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'exportAuditCsv',
      });

      const canonicalChangeId = await authorizeAuditScope(ctx, parsed.changeId);

      const result = await deps.approvalAuditService.exportAuditCsv({
        cloudId: ctx.cloudId,
        actorId: ctx.accountId,
        correlationId: ctx.correlationId,
        ...parsed,
        ...(canonicalChangeId ? { changeId: canonicalChangeId } : {}),
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }

      const validated = ExportAuditCsvOutputSchema.parse(result.value);
      logger.info('Audit CSV exported', {
        rowCount: validated.rowCount,
      });
      return validated;
    },
  };
}
