import type { AnalyticsService, ServiceError } from '../../services/analytics';
import type { ResolverRequest } from '../health/resolver';
import { extractRequestContext, type RequestContext } from '../lib/context';
import { AppError, ERROR_CODES } from '../lib/errors';
import {
  createInMemoryIdempotencyStore,
  executeIdempotent,
  type IdempotencyStore,
} from '../lib/idempotency';
import { createLogger } from '../lib/logger';
import {
  EraseSubjectOutputSchema,
  EraseSubjectRequestSchema,
  IngestEvaluationScoresOutputSchema,
  IngestEvaluationScoresRequestSchema,
  RunEvaluationOutputSchema,
  RunEvaluationRequestSchema,
  TrackEventOutputSchema,
  TrackEventRequestSchema,
  type EraseSubjectOutput,
  type IngestEvaluationScoresOutput,
  type RunEvaluationOutput,
  type TrackEventOutput,
} from './schema';

/**
 * Telemetry resolvers for client-originated product events and data-subject erasure.
 * The function layer refuses an event while consent is withdrawn without writing,
 * retrying, or logging its payload, and returns no error to the user
 * (architecture.md Product Events, NFR-033, NFR-024).
 */

export interface TelemetryAuthorizationPort {
  isAdmin(ctx: RequestContext): Promise<boolean>;
}

export interface TelemetryResolverDependencies {
  analyticsService: AnalyticsService;
  auth?: TelemetryAuthorizationPort;
  idempotencyStore?: IdempotencyStore;
}

function mapServiceError(error: ServiceError): AppError {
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
      return new AppError(ERROR_CODES.AUDIT_UNAVAILABLE, error.message);
    case 'DEPENDENCY_UNAVAILABLE':
      return new AppError(ERROR_CODES.DEPENDENCY_UNAVAILABLE, error.message);
    case 'INTERNAL_ERROR':
    default:
      return new AppError(ERROR_CODES.INTERNAL_ERROR, error.message);
  }
}

export function createTelemetryResolvers(deps: TelemetryResolverDependencies) {
  const idempotencyStore = deps.idempotencyStore ?? createInMemoryIdempotencyStore();

  async function requireAdmin(ctx: RequestContext, action: string): Promise<void> {
    if (!deps.auth || !(await deps.auth.isAdmin(ctx))) {
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        `Only an organization administrator can ${action}.`,
      );
    }
  }

  return {
    async trackEvent(req: ResolverRequest): Promise<TrackEventOutput> {
      const parsed = TrackEventRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({ correlationId: ctx.correlationId, resolver: 'trackEvent' });

      const result = await deps.analyticsService.emit({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        actorId: ctx.accountId,
        platform: ctx.product === 'confluence' ? 'confluence' : 'jira',
        ...(parsed.eventId ? { eventId: parsed.eventId } : {}),
        event: parsed.event,
      });

      if (!result.ok) {
        throw mapServiceError(result.error);
      }

      // Consent-off is deliberately not an error: product behavior is unchanged.
      if (result.value.reason) {
        return TrackEventOutputSchema.parse({
          accepted: result.value.accepted,
          reason: result.value.reason,
        });
      }

      logger.info('Product event accepted', {
        eventName: parsed.event.name,
        accepted: result.value.accepted,
        duplicate: result.value.duplicate,
      });
      return TrackEventOutputSchema.parse({ accepted: result.value.accepted });
    },

    async eraseSubject(req: ResolverRequest): Promise<EraseSubjectOutput> {
      const parsed = EraseSubjectRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      await requireAdmin(ctx, 'erase a subject from product analytics');

      const result = await deps.analyticsService.eraseSubject({
        cloudId: ctx.cloudId,
        accountId: parsed.subjectAccountId,
        correlationId: ctx.correlationId,
      });
      if (!result.ok) {
        throw mapServiceError(result.error);
      }

      return EraseSubjectOutputSchema.parse({ strippedRows: result.value.strippedRows });
    },

    async runEvaluation(req: ResolverRequest): Promise<RunEvaluationOutput> {
      const parsed = RunEvaluationRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await requireAdmin(ctx, 'run a model evaluation');

      const { result } = await executeIdempotent({
        store: idempotencyStore,
        scope: `${ctx.cloudId}:runEvaluation`,
        key: parsed.idempotencyKey,
        payload: parsed,
        fn: async () => {
          const response = await deps.analyticsService.runEvaluation({
            cloudId: ctx.cloudId,
            accountId: ctx.accountId,
            correlationId: ctx.correlationId,
            capability: parsed.capability,
            ...(parsed.datasetVersion ? { datasetVersion: parsed.datasetVersion } : {}),
            ...(parsed.modelId ? { modelId: parsed.modelId } : {}),
            idempotencyKey: parsed.idempotencyKey,
          });
          if (!response.ok) {
            throw mapServiceError(response.error);
          }
          return response.value;
        },
      });

      return RunEvaluationOutputSchema.parse({
        runId: result.runId,
        capability: result.capability,
        datasetId: result.datasetId,
        datasetVersion: result.datasetVersion,
        modelId: result.modelId,
        caseCount: result.caseCount,
        completedAt: result.completedAt,
      });
    },

    async ingestEvaluationScores(req: ResolverRequest): Promise<IngestEvaluationScoresOutput> {
      const parsed = IngestEvaluationScoresRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await requireAdmin(ctx, 'ingest evaluation scores');

      const { result } = await executeIdempotent({
        store: idempotencyStore,
        scope: `${ctx.cloudId}:ingestEvaluationScores`,
        key: parsed.idempotencyKey,
        payload: parsed,
        fn: async () => {
          const response = await deps.analyticsService.ingestEvaluationScores({
            cloudId: ctx.cloudId,
            accountId: ctx.accountId,
            correlationId: ctx.correlationId,
            capability: parsed.capability,
            datasetVersion: parsed.datasetVersion,
            rubricRevision: parsed.rubricRevision,
            ...(parsed.modelId ? { modelId: parsed.modelId } : {}),
            ...(parsed.notes ? { notes: parsed.notes } : {}),
            scores: parsed.scores,
            idempotencyKey: parsed.idempotencyKey,
          });
          if (!response.ok) {
            throw mapServiceError(response.error);
          }
          return response.value;
        },
      });

      return IngestEvaluationScoresOutputSchema.parse({
        evaluationRunId: result.evaluationRunId,
        capability: result.capability,
        datasetVersion: result.datasetVersion,
        caseCount: result.caseCount,
        passCount: result.passCount,
        metricName: result.metricName,
        metricValue: result.metricValue,
        threshold: result.threshold,
        status: result.status,
      });
    },
  };
}
