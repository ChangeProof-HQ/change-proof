import { createHash } from 'node:crypto';
import { ZodError } from 'zod';
import { findEvaluationDataset } from './datasets';
import { evaluateHumanScoreSheet } from './metrics';
import { IngestEvaluationScoresInputSchema, RunEvaluationInputSchema } from '../schemas';
import type {
  AnalyticsEvaluationDependencies,
  AnalyticsRepository,
  EvaluationCaseResult,
  EvaluationDataset,
  EvaluationRunArtifact,
  EvaluationRunRow,
  EvaluationStructuredValidation,
  IngestEvaluationScoresResult,
  Result,
  RunEvaluationResult,
  ServiceError,
  ServiceLogger,
  SqlDatabase,
  SqlExecutor,
} from '../types';

/**
 * Forge-hosted evaluation operations for the Analytics and Evaluation Service.
 * Specs: architecture.md (Analytics and Evaluation Service), schema.md (EvaluationRun),
 *        NFR-025, NFR-026, NFR-027, evals/AGENTS.md, ADR-004.
 *
 * `runEvaluation` records candidate responses and structured validation only. It
 * writes no EvaluationRun and claims no NFR status. `ingestEvaluationScores` is the
 * only writer of EvaluationRun, and only from validated human score sheets.
 */

const DEFAULT_RUN_LIMIT = 3;
const DEFAULT_INGEST_LIMIT = 10;
const DEFAULT_WINDOW_SECONDS = 60;

class AuditUnavailableError extends Error {
  constructor() {
    super('Evaluation audit store is unavailable.');
    this.name = 'AuditUnavailableError';
  }
}

function toValidationError(err: ZodError): ServiceError {
  return {
    code: 'VALIDATION_ERROR',
    message: 'Evaluation request failed validation.',
    details: err.issues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join('.') : '$',
      message: issue.message,
    })),
  };
}

function errorResult<T = never>(code: ServiceError['code'], message: string): Result<T> {
  return { ok: false, error: { code, message } };
}

function stableHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
}

function logSafely(
  logger: ServiceLogger | undefined,
  level: 'info' | 'warn' | 'error',
  message: string,
  fields: Parameters<ServiceLogger['info']>[1],
): void {
  if (!logger) return;
  logger[level](message, fields);
}

function assertPinnedModel(
  requested: string | undefined,
  evaluation: AnalyticsEvaluationDependencies,
): string | null {
  const modelId = requested ?? evaluation.pinnedModelId;
  return modelId === evaluation.pinnedModelId ? modelId : null;
}

export interface EvaluationOperationsDependencies {
  repo: AnalyticsRepository;
  db: SqlDatabase;
  evaluation?: AnalyticsEvaluationDependencies;
  logger?: ServiceLogger;
  now: () => string;
  generateId: () => string;
}

export function createEvaluationOperations(deps: EvaluationOperationsDependencies) {
  async function enforceRateLimit(
    kind: 'run' | 'ingest',
    cloudId: string,
    accountId: string,
    evaluation: AnalyticsEvaluationDependencies,
  ): Promise<Result<never> | null> {
    if (!evaluation.rateLimiter) return null;
    const limit =
      kind === 'run'
        ? (evaluation.runLimit ?? DEFAULT_RUN_LIMIT)
        : (evaluation.ingestLimit ?? DEFAULT_INGEST_LIMIT);
    try {
      const decision = await evaluation.rateLimiter.consume(
        `evaluation:${kind}:${cloudId}:${accountId}`,
        limit,
        evaluation.rateLimitWindowSeconds ?? DEFAULT_WINDOW_SECONDS,
      );
      if (!decision.allowed) {
        return errorResult(
          'RATE_LIMITED',
          `Evaluation ${kind} rate limit exceeded. Retry after ${decision.retryAfterSeconds} seconds.`,
        );
      }
      return null;
    } catch {
      return errorResult('DEPENDENCY_UNAVAILABLE', 'Evaluation rate limiting is unavailable.');
    }
  }

  async function runCaseSafely(
    evaluation: AnalyticsEvaluationDependencies,
    dataset: EvaluationDataset,
    datasetCase: EvaluationDataset['cases'][number],
    modelId: string,
    correlationId: string,
  ): Promise<EvaluationCaseResult> {
    const startedMs = Date.now();
    try {
      const result = await evaluation.modelPort.runCase({
        capability: dataset.capability as EvaluationRunRow['capability'],
        datasetCase,
        correlationId,
        modelId,
      });
      return {
        caseId: datasetCase.id,
        modelId,
        promptVersion: result.promptVersion,
        response: result.response,
        structuredValidation: result.structuredValidation,
        latencyMs: result.latencyMs,
      };
    } catch {
      const validation: EvaluationStructuredValidation = {
        valid: false,
        reasons: ['model_port_unavailable'],
      };
      return {
        caseId: datasetCase.id,
        modelId,
        promptVersion: 'unavailable',
        response: null,
        structuredValidation: validation,
        latencyMs: Math.max(0, Date.now() - startedMs),
      };
    }
  }

  return {
    async runEvaluation(input: unknown): Promise<Result<RunEvaluationResult>> {
      const startedMs = Date.now();
      const parsed = RunEvaluationInputSchema.safeParse(input);
      if (!parsed.success) {
        return { ok: false, error: toValidationError(parsed.error) };
      }
      const data = parsed.data;
      const evaluation = deps.evaluation;
      if (!evaluation) {
        return errorResult(
          'DEPENDENCY_UNAVAILABLE',
          'The Forge evaluation runner is not configured.',
        );
      }

      const modelId = assertPinnedModel(data.modelId, evaluation);
      if (!modelId) {
        return errorResult(
          'VALIDATION_ERROR',
          `Evaluation must use the pinned model '${evaluation.pinnedModelId}'.`,
        );
      }

      const dataset = findEvaluationDataset(data.capability, data.datasetVersion);
      if (!dataset) {
        return errorResult(
          'VALIDATION_ERROR',
          `No ${data.capability} evaluation dataset matches dataset version '${
            data.datasetVersion ?? 'current'
          }'.`,
        );
      }

      const limited = await enforceRateLimit('run', data.cloudId, data.accountId, evaluation);
      if (limited) return limited;

      const runId = data.idempotencyKey
        ? `eval-${stableHash({ cloudId: data.cloudId, key: data.idempotencyKey })}`
        : `eval-${deps.generateId()}`;
      const startedAt = deps.now();
      const cases: EvaluationCaseResult[] = [];
      for (const datasetCase of dataset.cases) {
        cases.push(
          await runCaseSafely(
            evaluation,
            dataset,
            datasetCase,
            modelId,
            data.correlationId ?? runId,
          ),
        );
      }
      const completedAt = deps.now();

      const artifact: EvaluationRunArtifact = {
        runId,
        cloudId: data.cloudId,
        capability: data.capability,
        datasetId: dataset.datasetId,
        datasetVersion: dataset.version,
        modelId,
        seed: dataset.seed,
        startedAt,
        completedAt,
        nfrStatusClaimed: false,
        cases,
      };

      let created: boolean;
      try {
        created = await evaluation.artifactStore.put(`evaluation:run:${runId}`, artifact);
      } catch {
        return errorResult(
          'DEPENDENCY_UNAVAILABLE',
          'The evaluation artifact store is unavailable.',
        );
      }

      const result = {
        runId,
        capability: data.capability,
        datasetId: dataset.datasetId,
        datasetVersion: dataset.version,
        modelId,
        caseCount: cases.length,
        completedAt,
        duplicate: !created,
      };

      if (created && evaluation.audit) {
        const audit = await evaluation.audit.recordEvaluationEvent({
          cloudId: data.cloudId,
          actorId: data.accountId,
          correlationId: data.correlationId ?? runId,
          targetId: runId,
          event: 'evaluation_run',
          occurredAt: completedAt,
          summary: `run capability=${data.capability} datasetVersion=${dataset.version} cases=${cases.length}`,
        });
        if (!audit.ok) {
          await evaluation.artifactStore.delete(`evaluation:run:${runId}`).catch(() => {});
          return errorResult('AUDIT_UNAVAILABLE', 'Evaluation run blocked: audit unavailable.');
        }
      }

      logSafely(deps.logger, 'info', 'Evaluation run recorded.', {
        correlationId: data.correlationId,
        cloudId: data.cloudId,
        service: 'analytics',
        operation: 'runEvaluation',
        outcome: 'success',
        count: cases.length,
        durationMs: Math.max(0, Date.now() - startedMs),
      });

      return { ok: true, value: result };
    },

    async ingestEvaluationScores(input: unknown): Promise<Result<IngestEvaluationScoresResult>> {
      const startedMs = Date.now();
      const parsed = IngestEvaluationScoresInputSchema.safeParse(input);
      if (!parsed.success) {
        return { ok: false, error: toValidationError(parsed.error) };
      }
      const data = parsed.data;
      const evaluation = deps.evaluation;
      if (!evaluation) {
        return errorResult(
          'DEPENDENCY_UNAVAILABLE',
          'The Forge evaluation runner is not configured.',
        );
      }

      const modelId = assertPinnedModel(data.modelId, evaluation);
      if (!modelId) {
        return errorResult(
          'VALIDATION_ERROR',
          `Evaluation must use the pinned model '${evaluation.pinnedModelId}'.`,
        );
      }

      const dataset = findEvaluationDataset(data.capability, data.datasetVersion);
      if (!dataset) {
        return errorResult(
          'VALIDATION_ERROR',
          `No ${data.capability} evaluation dataset matches dataset version '${data.datasetVersion}'.`,
        );
      }
      if (dataset.rubricRevision !== data.rubricRevision) {
        return errorResult(
          'VALIDATION_ERROR',
          `Rubric revision '${data.rubricRevision}' does not match the dataset's '${dataset.rubricRevision}'.`,
        );
      }

      const metric = evaluateHumanScoreSheet(dataset, data.scores);
      if (!metric.ok) {
        return metric;
      }

      const limited = await enforceRateLimit('ingest', data.cloudId, data.accountId, evaluation);
      if (limited) return limited;

      const sortedScores = [...data.scores].sort((a, b) => {
        const caseOrder = a.caseId.localeCompare(b.caseId);
        return caseOrder !== 0 ? caseOrder : a.reviewerRole.localeCompare(b.reviewerRole);
      });
      const evaluationRunId = `evalrun-${stableHash({
        cloudId: data.cloudId,
        capability: data.capability,
        datasetVersion: data.datasetVersion,
        rubricRevision: data.rubricRevision,
        scores: sortedScores,
        ...(data.idempotencyKey ? { key: data.idempotencyKey } : {}),
      })}`;
      const runAt = deps.now();
      const row: EvaluationRunRow = {
        cloudId: data.cloudId,
        id: evaluationRunId,
        modelId,
        capability: data.capability,
        datasetVersion: dataset.version,
        caseCount: metric.value.caseCount,
        passCount: metric.value.passCount,
        metricName: dataset.metricName,
        metricValue: metric.value.metricValue,
        threshold: dataset.threshold,
        status: metric.value.status,
        runBy: data.accountId,
        runAt,
        notes: [
          `rubric=${dataset.rubricRevision}`,
          `reviewers=${dataset.reviewerRoles.join(',')}`,
          `failing=${metric.value.failingCaseIds.join(',') || 'none'}`,
          ...(data.notes ? [data.notes] : []),
        ].join('; '),
      };

      let inserted = false;
      try {
        await deps.db.withTransaction(async (tx: SqlExecutor) => {
          inserted = await deps.repo.insertEvaluationRun(row, tx);
          if (!inserted) return;
          if (!evaluation.audit) return;
          const audit = await evaluation.audit.recordEvaluationEvent(
            {
              cloudId: data.cloudId,
              actorId: data.accountId,
              correlationId: data.correlationId ?? evaluationRunId,
              targetId: evaluationRunId,
              event: 'evaluation_scores_ingested',
              occurredAt: runAt,
              summary: `ingest capability=${data.capability} datasetVersion=${dataset.version} status=${metric.value.status} pass=${metric.value.passCount}/${metric.value.caseCount}`,
            },
            tx,
          );
          if (!audit.ok) {
            throw new AuditUnavailableError();
          }
        });
      } catch (err) {
        if (err instanceof AuditUnavailableError) {
          return errorResult(
            'AUDIT_UNAVAILABLE',
            'Evaluation ingestion blocked: audit unavailable.',
          );
        }
        return errorResult('INTERNAL_ERROR', 'Evaluation ingestion could not be stored.');
      }

      logSafely(deps.logger, 'info', 'Evaluation score sheet ingested.', {
        correlationId: data.correlationId,
        cloudId: data.cloudId,
        service: 'analytics',
        operation: 'ingestEvaluationScores',
        outcome: 'success',
        count: metric.value.caseCount,
        durationMs: Math.max(0, Date.now() - startedMs),
      });

      return {
        ok: true,
        value: {
          evaluationRunId,
          capability: data.capability,
          datasetVersion: dataset.version,
          caseCount: metric.value.caseCount,
          passCount: metric.value.passCount,
          metricName: dataset.metricName,
          metricValue: metric.value.metricValue,
          threshold: dataset.threshold,
          status: metric.value.status,
          duplicate: !inserted,
        },
      };
    },
  };
}
