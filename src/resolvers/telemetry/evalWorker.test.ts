// @vitest-environment node
/**
 * Async evaluation queue worker tests.
 * Specs: architecture.md (long work runs through an async queue; consumer
 *        functions may declare a 300 s timeout), NFR-025..NFR-027, issue #246.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  runEvaluation: vi.fn(),
  kvsGet: vi.fn(),
  kvsSet: vi.fn(),
}));

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: mocks.kvsGet,
    set: mocks.kvsSet,
    delete: vi.fn(),
  },
}));

vi.mock('../bootstrap', () => ({
  getProductionServices: () => ({
    analyticsService: {
      runEvaluation: mocks.runEvaluation,
    },
  }),
}));

import type { AsyncEvent } from '@forge/events';
import { AppError } from '../lib/errors';
import { handler, processEvaluationJob } from './evalWorker';
import { evaluationJobStorageKey, type EvaluationJobState } from './schema';

const JOB_ID = 'evaljob-246';
const STORAGE_KEY = evaluationJobStorageKey(JOB_ID);

function jobInput(overrides: Record<string, unknown> = {}) {
  return {
    cloudId: 'cloud-1',
    accountId: 'acc-admin',
    capability: 'assessment_drafting',
    modelId: 'claude-sonnet-4-6',
    idempotencyKey: 'eval-run-246',
    ...overrides,
  };
}

function storedStates(): EvaluationJobState[] {
  return mocks.kvsSet.mock.calls.map((call) => call[1] as EvaluationJobState);
}

describe('evaluation queue worker', () => {
  beforeEach(() => {
    mocks.runEvaluation.mockReset();
    mocks.kvsGet.mockReset();
    mocks.kvsSet.mockReset();
    mocks.kvsSet.mockResolvedValue(undefined);
    mocks.kvsGet.mockResolvedValue(undefined);
  });

  it('records running then complete with the service result and runId', async () => {
    const value = {
      runId: 'eval-run-9',
      capability: 'assessment_drafting',
      datasetId: 'assessment-drafting',
      datasetVersion: '1.0.0',
      modelId: 'claude-sonnet-4-6',
      caseCount: 10,
      completedAt: '2026-12-19T09:00:10.000Z',
      duplicate: false,
    };
    mocks.runEvaluation.mockResolvedValue({ ok: true, value });

    const state = await processEvaluationJob({
      body: { jobId: JOB_ID, input: jobInput() },
    });

    expect(mocks.runEvaluation).toHaveBeenCalledWith(jobInput());
    expect(mocks.kvsSet).toHaveBeenCalledTimes(2);
    expect(mocks.kvsSet).toHaveBeenNthCalledWith(
      1,
      STORAGE_KEY,
      expect.objectContaining({ jobId: JOB_ID, status: 'running' }),
    );
    expect(mocks.kvsSet).toHaveBeenNthCalledWith(
      2,
      STORAGE_KEY,
      expect.objectContaining({
        jobId: JOB_ID,
        status: 'complete',
        runId: 'eval-run-9',
        result: value,
      }),
    );
    expect(storedStates().map((entry) => entry.status)).toEqual(['running', 'complete']);
    expect(state.status).toBe('complete');
    expect(state.runId).toBe('eval-run-9');
    expect(state.result).toEqual(value);
  });

  it('records running then a typed error state when the service returns a failure', async () => {
    mocks.runEvaluation.mockResolvedValue({
      ok: false,
      error: { code: 'RATE_LIMITED', message: 'Evaluation run rate limit exceeded.' },
    });

    const state = await processEvaluationJob({
      body: { jobId: JOB_ID, input: jobInput() },
    });

    expect(mocks.kvsSet).toHaveBeenCalledTimes(2);
    expect(storedStates().map((entry) => entry.status)).toEqual(['running', 'error']);
    expect(state).toMatchObject({
      jobId: JOB_ID,
      status: 'error',
      error: { code: 'RATE_LIMITED', message: 'Evaluation run rate limit exceeded.' },
    });
  });

  it('records a terminal error state and never leaves running when the service throws', async () => {
    mocks.runEvaluation.mockRejectedValue(new Error('upstream exploded with secret payload'));

    const state = await processEvaluationJob({
      body: { jobId: JOB_ID, input: jobInput() },
    });

    const statuses = storedStates().map((entry) => entry.status);
    expect(statuses).toEqual(['running', 'error']);
    expect(statuses[statuses.length - 1]).not.toBe('running');
    expect(state).toMatchObject({
      jobId: JOB_ID,
      status: 'error',
      error: { code: 'INTERNAL_ERROR' },
    });
    expect(JSON.stringify(state)).not.toContain('secret payload');
  });

  it('preserves model, idempotency, and correlation fields in the service input', async () => {
    mocks.runEvaluation.mockResolvedValue({
      ok: false,
      error: { code: 'VALIDATION_ERROR', message: 'Unpinned model.' },
    });
    const input = jobInput({
      modelId: 'not-the-pinned-model',
      correlationId: 'corr-246',
      datasetVersion: '1.0.0',
    });

    await processEvaluationJob({ body: { jobId: JOB_ID, input } });

    expect(mocks.runEvaluation).toHaveBeenCalledWith(input);
  });

  it('rejects an invalid queue payload with a typed validation AppError and writes no state', async () => {
    await expect(
      processEvaluationJob({ body: { jobId: JOB_ID, input: { capability: 'bogus' } } }),
    ).rejects.toBeInstanceOf(AppError);

    expect(mocks.kvsSet).not.toHaveBeenCalled();
    expect(mocks.runEvaluation).not.toHaveBeenCalled();
  });

  it('v2 consumer handler passes event.body to the evaluation job processor', async () => {
    mocks.runEvaluation.mockResolvedValue({
      ok: false,
      error: { code: 'VALIDATION_ERROR', message: 'Unpinned model.' },
    });
    const event: AsyncEvent = {
      body: { jobId: JOB_ID, input: jobInput() },
      queueName: 'eval-evaluation-queue',
      jobId: 'job-250',
      eventId: 'event-250',
    };

    const state = await handler(event, {});

    expect(mocks.runEvaluation).toHaveBeenCalledWith(jobInput());
    expect(state).toMatchObject({ jobId: JOB_ID, status: 'error' });
  });
});
