import type { AsyncEvent } from '@forge/events';
import { kvs } from '@forge/kvs';
import { getProductionServices } from '../bootstrap';
import { AppError, ERROR_CODES } from '../lib/errors';
import { createLogger } from '../lib/logger';
import {
  evaluationJobStorageKey,
  EvaluationJobEventSchema,
  type EvaluationJobError,
  type EvaluationJobState,
} from './schema';

/**
 * Forge async queue consumer for pilot evaluation runs (issue #246).
 * Specs: architecture.md (long work is dispatched through an async queue and
 *        polled later; consumer functions may declare a 300 s timeout),
 *        NFR-025..NFR-027.
 *
 * The worker runs the unchanged Analytics and Evaluation Service `runEvaluation`
 * with the original input so idempotency, pinned-model, rate-limit, and audit
 * behavior stay in the service. It writes `running`, then always records a
 * terminal state (`complete` or `error`) under `evaluation:job:<jobId>`.
 */

export interface AsyncEvaluationQueueEvent {
  body: unknown;
  context?: {
    correlationId?: string;
  };
}

function recordTerminalError(
  jobId: string,
  error: EvaluationJobError,
  logger: ReturnType<typeof createLogger>,
  message: string,
): Promise<EvaluationJobState> {
  const failed: EvaluationJobState = {
    jobId,
    status: 'error',
    error,
    updatedAt: new Date().toISOString(),
  };
  logger.warn(message, { jobId, errorCode: error.code });
  return kvs.set(evaluationJobStorageKey(jobId), failed).then(() => failed);
}

export async function processEvaluationJob(
  event: AsyncEvaluationQueueEvent,
): Promise<EvaluationJobState> {
  const parsed = EvaluationJobEventSchema.safeParse(event?.body);
  if (!parsed.success) {
    throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Evaluation job payload failed validation.', {
      details: parsed.error.issues.map((issue) => ({
        path: issue.path.length > 0 ? issue.path.join('.') : '$',
        message: issue.message,
      })),
    });
  }

  const { jobId, input } = parsed.data;
  const logger = createLogger({
    correlationId: input.correlationId ?? jobId,
    resolver: 'processEvaluationJob',
  });

  const running: EvaluationJobState = {
    jobId,
    status: 'running',
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await kvs.set(evaluationJobStorageKey(jobId), running);

  try {
    const result = await getProductionServices().analyticsService.runEvaluation(input);
    if (!result.ok) {
      const error: EvaluationJobError = {
        code: result.error.code,
        message: result.error.message,
        ...(result.error.details ? { details: result.error.details } : {}),
      };
      return await recordTerminalError(jobId, error, logger, 'Evaluation job failed');
    }

    const completedAt = new Date().toISOString();
    const complete: EvaluationJobState = {
      jobId,
      status: 'complete',
      runId: result.value.runId,
      result: result.value,
      updatedAt: completedAt,
    };
    await kvs.set(evaluationJobStorageKey(jobId), complete);
    logger.info('Evaluation job completed', { jobId, runId: result.value.runId });
    return complete;
  } catch {
    const error: EvaluationJobError = {
      code: 'INTERNAL_ERROR',
      message: 'Evaluation run failed.',
    };
    try {
      return await recordTerminalError(jobId, error, logger, 'Evaluation job threw');
    } catch {
      // The terminal state write itself failed; return the typed error state
      // so the caller never observes a silent success.
      return {
        jobId,
        status: 'error',
        error,
        updatedAt: new Date().toISOString(),
      };
    }
  }
}

/**
 * Forge async consumer entry referenced by `eval-evaluation-consumer` in manifest.yml.
 * Accepts the @forge/events v2 `AsyncEvent` and delegates its body to the processor.
 */
export async function handler(event: AsyncEvent, context?: unknown): Promise<EvaluationJobState> {
  void context;
  return await processEvaluationJob(event);
}
