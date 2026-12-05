import { createHmac, randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { findForbiddenField, ProductEventSchema } from './catalog';
import { createEvaluationOperations } from './evaluation/evaluation';
import { createAnalyticsRepository } from './repository';
import {
  EmitProductEventInputSchema,
  EraseSubjectInputSchema,
  RunRetentionInputSchema,
  ServiceLogFieldsSchema,
} from './schemas';
import type {
  AnalyticsService,
  AnalyticsServiceDependencies,
  ProductEventRow,
  Result,
  ServiceError,
  ServiceLogger,
} from './types';

export type {
  AnalyticsConfigPort,
  AnalyticsEvaluationDependencies,
  AnalyticsRepository,
  AnalyticsSaltPort,
  AnalyticsService,
  AnalyticsServiceDependencies,
  EmitProductEventResult,
  EraseSubjectResult,
  EvaluationArtifactStorePort,
  EvaluationAuditPort,
  EvaluationCapability,
  EvaluationCaseFixture,
  EvaluationCaseResult,
  EvaluationDataset,
  EvaluationMetricRunResult,
  EvaluationModelCaseResult,
  EvaluationModelPort,
  EvaluationRateLimitDecision,
  EvaluationRateLimitPort,
  EvaluationReviewerRole,
  EvaluationRunArtifact,
  EvaluationRunRow,
  EvaluationRunStatus,
  EvaluationScoreSheet,
  EvaluationStructuredValidation,
  HumanScoreEntry,
  IngestEvaluationScoresInput,
  IngestEvaluationScoresResult,
  ProductEventName,
  ProductEventPlatform,
  RetentionRunResult,
  RunEvaluationInput,
  RunEvaluationResult,
  ServiceError,
  ServiceErrorCode,
  Result,
  ServiceLogFields,
  ServiceLogger,
  SqlDatabase,
  SqlExecutor,
  SqlParameter,
  SqlQueryResult,
} from './types';

export {
  EmitProductEventInputSchema,
  EraseSubjectInputSchema,
  EvaluationCapabilitySchema,
  EvaluationReviewerRoleSchema,
  EvaluationScoreSheetSchema,
  HumanScoreEntrySchema,
  IngestEvaluationScoresInputSchema,
  ProductEventPlatformSchema,
  ReviewerReferenceSchema,
  RunEvaluationInputSchema,
  RunRetentionInputSchema,
  ServiceLogFieldsSchema,
} from './schemas';
export {
  findForbiddenField,
  PRODUCT_EVENT_NAMES,
  ProductEventSchema,
  type ProductEvent,
} from './catalog';
export {
  ALL_EVALUATION_DATASETS,
  EVALUATION_DATASETS_BY_CAPABILITY,
  findEvaluationCase,
  findEvaluationDataset,
  findEvaluationDatasetByCapability,
} from './evaluation/datasets';
export {
  CAPABILITY_METRICS,
  CASE_PASS_MARK,
  REVIEWER_COVERAGE,
  evaluateEvaluationGroup,
  type CapabilityMetricSpec,
  type ReviewerRequirement,
} from './evaluation/metrics';
export {
  archiveEvaluationScoreSheet,
  archiveEvaluationScoreSheets,
  type ArchivedEvaluationScoreSheet,
  type ArchivedHumanScoreEntry,
} from './evaluation/score-sheet';
export type {
  EvaluationCaseExpectation,
  EvaluationDatasetCapability,
} from './evaluation/dataset-contracts';
export { SERVICE_EVALUATION_CAPABILITIES } from './evaluation/dataset-contracts';

/** The catalog's retention window (NFR-033). */
export const PRODUCT_EVENT_RETENTION_MONTHS = 25;

function toValidationError(err: ZodError): ServiceError {
  return {
    code: 'VALIDATION_ERROR',
    message: 'Product event failed validation.',
    details: err.issues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join('.') : '$',
      message: issue.message,
    })),
  };
}

function errorResult(code: ServiceError['code'], message: string): Result<never> {
  return { ok: false, error: { code, message } };
}

/**
 * HMAC-SHA256 pseudonym. The salt never leaves the installation and the raw id is
 * never stored, logged, or joined back to a customer record
 * (architecture.md Product Events).
 */
export function derivePseudonym(salt: string, scope: string, value: string): string {
  return createHmac('sha256', salt).update(`${scope}:${value}`).digest('hex');
}

export function subtractMonths(iso: string, months: number): string {
  const date = new Date(iso);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString();
}

function logSafely(
  logger: ServiceLogger | undefined,
  level: 'info' | 'warn' | 'error',
  message: string,
  fields: Parameters<ServiceLogger['info']>[1],
): void {
  if (!logger) return;
  const parsed = ServiceLogFieldsSchema.safeParse(fields);
  if (parsed.success) {
    logger[level](message, parsed.data);
  }
}

/**
 * Analytics and Evaluation Service: the only writer of product events.
 *
 * Validates every event against the catalog, applies the organization-level
 * consent gate, derives pseudonymous references with a per-installation salt,
 * and appends one row per occurrence. It also runs the 25-month retention job
 * and data-subject erasure (architecture.md Product Events, NFR-033).
 */
export function createAnalyticsService(deps: AnalyticsServiceDependencies): AnalyticsService {
  const repo = createAnalyticsRepository(deps.db);
  const now = deps.now ?? (() => new Date().toISOString());
  const generateId = deps.generateId ?? (() => randomUUID());
  const defaultPlatform = deps.defaultPlatform ?? 'jira';
  const defaultAppVersion = deps.defaultAppVersion ?? '0.1.0';
  const defaultLocale = deps.defaultLocale ?? 'en';
  const evaluation = createEvaluationOperations({
    repo,
    db: deps.db,
    evaluation: deps.evaluation,
    logger: deps.logger,
    now,
    generateId,
  });

  async function consentFor(cloudId: string, correlationId?: string): Promise<boolean> {
    try {
      const consent = await deps.configPort.isAnalyticsEnabled({
        cloudId,
        ...(correlationId ? { correlationId } : {}),
      });
      return consent.ok ? consent.value : false;
    } catch {
      // Fail closed: an unreadable switch is never evidence of consent.
      return false;
    }
  }

  return {
    async emit(input: unknown) {
      const startedMs = Date.now();
      const parsed = EmitProductEventInputSchema.safeParse(input);
      if (!parsed.success) {
        return { ok: false, error: toValidationError(parsed.error) };
      }
      const data = parsed.data;

      const forbiddenPath = findForbiddenField(data.event.payload);
      if (forbiddenPath) {
        logSafely(deps.logger, 'warn', 'Product event dropped: forbidden free-text field.', {
          correlationId: data.correlationId,
          cloudId: data.cloudId,
          service: 'analytics',
          operation: 'emit',
          outcome: 'dropped',
          errorCode: 'VALIDATION_ERROR',
          durationMs: Date.now() - startedMs,
        });
        return {
          ok: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Product events may not carry free text or document references.',
            details: [{ path: forbiddenPath, message: 'Forbidden field.' }],
          },
        };
      }

      // Consent gate: no write, retry, or payload log while analytics is off.
      const enabled = await consentFor(data.cloudId, data.correlationId);
      if (!enabled) {
        return {
          ok: true,
          value: { accepted: false, duplicate: false, reason: 'consent_disabled' },
        };
      }

      let salt: string;
      try {
        salt = await deps.saltPort.getSalt(data.cloudId);
      } catch {
        return errorResult(
          'DEPENDENCY_UNAVAILABLE',
          'Product analytics is unavailable because its pseudonymization key could not be read.',
        );
      }

      const actorId = data.actorId ?? null;
      const actorRef =
        actorId === null || actorId === 'system'
          ? 'system'
          : derivePseudonym(salt, 'actor', actorId);
      const installationRef = derivePseudonym(salt, 'installation', data.cloudId);
      const occurredAt = data.occurredAt ?? now();
      const eventId = data.eventId ?? generateId();

      const row: ProductEventRow = {
        cloudId: data.cloudId,
        eventId,
        eventName: data.event.name,
        occurredAt,
        actorRef,
        installationRef,
        platform: data.platform ?? defaultPlatform,
        appVersion: data.appVersion ?? defaultAppVersion,
        locale: data.locale ?? defaultLocale,
        payload: JSON.stringify(data.event.payload),
        aggregateCount: 1,
        anonymized: false,
        createdAt: now(),
      };

      try {
        const inserted = await deps.db.withTransaction((tx) => repo.insertEvent(row, tx));
        logSafely(deps.logger, 'info', 'Product event recorded.', {
          correlationId: data.correlationId,
          cloudId: data.cloudId,
          service: 'analytics',
          operation: 'emit',
          outcome: 'success',
          count: inserted ? 1 : 0,
          durationMs: Date.now() - startedMs,
        });
        return { ok: true, value: { accepted: true, duplicate: !inserted } };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Product analytics could not record the event.');
      }
    },

    async runRetention(input?: unknown) {
      const parsed = RunRetentionInputSchema.safeParse(input);
      if (!parsed.success) {
        return { ok: false, error: toValidationError(parsed.error) };
      }

      const at = now();
      const cutoff = subtractMonths(at, PRODUCT_EVENT_RETENTION_MONTHS);
      let installations: string[];
      try {
        installations = parsed.data?.cloudId
          ? [parsed.data.cloudId]
          : await repo.listInstallations();
      } catch {
        return errorResult(
          'INTERNAL_ERROR',
          'Product-event retention could not read installations.',
        );
      }

      let removedDetailRows = 0;
      try {
        for (const cloudId of installations) {
          removedDetailRows += await deps.db.withTransaction((tx) =>
            repo.aggregateExpiredEvents(tx, cloudId, cutoff, at),
          );
        }
      } catch {
        return errorResult('INTERNAL_ERROR', 'Product-event retention could not complete.');
      }

      logSafely(deps.logger, 'info', 'Product-event retention completed.', {
        service: 'analytics',
        operation: 'runRetention',
        outcome: 'success',
        count: removedDetailRows,
      });

      return {
        ok: true,
        value: {
          installations: installations.length,
          aggregatedEvents: removedDetailRows,
          removedDetailRows,
          cutoff,
        },
      };
    },

    async eraseSubject(input: unknown) {
      const parsed = EraseSubjectInputSchema.safeParse(input);
      if (!parsed.success) {
        return { ok: false, error: toValidationError(parsed.error) };
      }
      const data = parsed.data;

      let salt: string;
      try {
        salt = await deps.saltPort.getSalt(data.cloudId);
      } catch {
        return errorResult(
          'DEPENDENCY_UNAVAILABLE',
          'Data-subject erasure is unavailable because the pseudonymization key could not be read.',
        );
      }

      const actorRef = derivePseudonym(salt, 'actor', data.accountId);
      try {
        const strippedRows = await deps.db.withTransaction((tx) =>
          repo.stripActorRef(tx, data.cloudId, actorRef),
        );
        logSafely(deps.logger, 'info', 'Product-event subject reference erased.', {
          correlationId: data.correlationId,
          cloudId: data.cloudId,
          service: 'analytics',
          operation: 'eraseSubject',
          outcome: 'success',
          count: strippedRows,
        });
        return { ok: true, value: { strippedRows } };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Data-subject erasure could not complete.');
      }
    },

    runEvaluation: evaluation.runEvaluation,
    ingestEvaluationScores: evaluation.ingestEvaluationScores,
  };
}

export interface ProductEventEmitter {
  emit(input: unknown): Promise<Result<{ accepted: boolean }>>;
}

/**
 * Emits a product event without ever letting analytics change product behavior.
 * A consent refusal, a validation drop, or an analytics outage is swallowed.
 */
export async function emitSafely(
  emitter: ProductEventEmitter | undefined,
  input: unknown,
): Promise<void> {
  if (!emitter) return;
  try {
    await emitter.emit(input);
  } catch {
    // Telemetry is best effort; the product operation has already succeeded.
  }
}

export { ProductEventSchema as ProductEventCatalogSchema };
