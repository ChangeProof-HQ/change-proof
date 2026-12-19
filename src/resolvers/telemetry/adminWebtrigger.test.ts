// @vitest-environment node
/**
 * Token-gated admin evaluation webtrigger tests.
 * Specs: architecture.md (Analytics and Evaluation Service; gated, audited admin
 *        actions; long work is dispatched through an async queue), NFR-025..NFR-027,
 *        evals/AGENTS.md (reproducible, immutable artifacts), issues #242 and #246.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  runEvaluation: vi.fn(),
  ingestEvaluationScores: vi.fn(),
  kvsGet: vi.fn(),
  kvsSet: vi.fn(),
  queuePush: vi.fn(),
}));

const queueControl = vi.hoisted(() => ({
  failCreate: false,
  failPush: false,
}));

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: mocks.kvsGet,
    set: mocks.kvsSet,
    delete: vi.fn(),
  },
}));

vi.mock('@forge/events', () => ({
  Queue: class {
    constructor() {
      if (queueControl.failCreate) {
        throw new Error('queue unavailable');
      }
    }

    async push(payload: unknown) {
      if (queueControl.failPush) {
        throw new Error('queue push failed');
      }
      return await mocks.queuePush(payload);
    }
  },
}));

vi.mock('../bootstrap', () => ({
  getProductionServices: () => ({
    analyticsService: {
      runEvaluation: mocks.runEvaluation,
      ingestEvaluationScores: mocks.ingestEvaluationScores,
    },
  }),
}));

import {
  EVAL_ADMIN_TOKEN_ENV,
  EVAL_ADMIN_TOKEN_HEADER,
  handler,
  type AdminWebtriggerRequest,
} from './adminWebtrigger';
import { evaluationJobStorageKey, type EvaluationJobState } from './schema';

const TOKEN = 'eval-admin-secret-sentinel-4f9c2a';

const ORIGINAL_TOKEN = process.env[EVAL_ADMIN_TOKEN_ENV];

function request(
  body: unknown,
  options: {
    token?: string | null;
    queryParameters?: AdminWebtriggerRequest['queryParameters'];
  } = {},
): AdminWebtriggerRequest {
  const headers: Record<string, string[]> = {};
  const token = options.token === undefined ? TOKEN : options.token;
  if (token !== null) headers[EVAL_ADMIN_TOKEN_HEADER] = [token];
  return {
    method: 'POST',
    path: '/',
    headers,
    body: JSON.stringify(body),
    ...(options.queryParameters ? { queryParameters: options.queryParameters } : {}),
  };
}

function runInput(overrides: Record<string, unknown> = {}) {
  return {
    cloudId: 'cloud-1',
    accountId: 'acc-admin',
    capability: 'assessment_drafting',
    idempotencyKey: 'eval-run-1',
    ...overrides,
  };
}

function ingestInput(overrides: Record<string, unknown> = {}) {
  return {
    cloudId: 'cloud-1',
    accountId: 'acc-admin',
    capability: 'assessment_drafting',
    idempotencyKey: 'eval-ingest-1',
    sheets: [
      {
        datasetId: 'assessment-drafting',
        datasetVersion: '2.0.0',
        rubricRevision: 'rubric-drafting-v1',
        scores: [
          {
            caseId: 'draft-001',
            reviewerReference: 'ref-a',
            reviewerRole: 'manufacturing_engineer',
            score: 1,
          },
        ],
      },
    ],
    ...overrides,
  };
}

const ARTIFACT = {
  runId: 'eval-run-1',
  cloudId: 'cloud-1',
  capability: 'assessment_drafting',
  datasetId: 'assessment-drafting',
  datasetVersion: '1.0.0',
  modelId: 'claude-sonnet-4-6',
  seed: 42,
  startedAt: '2026-12-19T09:00:00.000Z',
  completedAt: '2026-12-19T09:00:01.000Z',
  nfrStatusClaimed: false,
  cases: [],
};

function jobComplete(overrides: Partial<EvaluationJobState> = {}): EvaluationJobState {
  return {
    jobId: 'evaljob-1',
    status: 'complete',
    runId: 'eval-run-1',
    result: {
      runId: 'eval-run-1',
      capability: 'assessment_drafting',
      datasetId: 'assessment-drafting',
      datasetVersion: '1.0.0',
      modelId: 'claude-sonnet-4-6',
      caseCount: 3,
      completedAt: '2026-12-19T09:00:01.000Z',
      duplicate: false,
    },
    updatedAt: '2026-12-19T09:00:01.000Z',
    ...overrides,
  };
}

describe('admin evaluation webtrigger', () => {
  beforeEach(() => {
    process.env[EVAL_ADMIN_TOKEN_ENV] = TOKEN;
    mocks.runEvaluation.mockReset();
    mocks.ingestEvaluationScores.mockReset();
    mocks.kvsGet.mockReset();
    mocks.kvsSet.mockReset();
    mocks.queuePush.mockReset();
    mocks.kvsSet.mockResolvedValue(undefined);
    mocks.queuePush.mockResolvedValue(undefined);
    queueControl.failCreate = false;
    queueControl.failPush = false;
  });

  afterEach(() => {
    if (ORIGINAL_TOKEN === undefined) delete process.env[EVAL_ADMIN_TOKEN_ENV];
    else process.env[EVAL_ADMIN_TOKEN_ENV] = ORIGINAL_TOKEN;
  });

  it('fails closed with no detail when CHANGEPROOF_EVAL_TOKEN is missing or empty', async () => {
    delete process.env[EVAL_ADMIN_TOKEN_ENV];
    const missing = await handler(request({ action: 'run', input: runInput() }));
    expect([401, 403]).toContain(missing.statusCode);
    expect(missing.body).toBe('');

    process.env[EVAL_ADMIN_TOKEN_ENV] = '   ';
    const empty = await handler(request({ action: 'run', input: runInput() }));
    expect([401, 403]).toContain(empty.statusCode);
    expect(empty.body).toBe('');
    expect(mocks.queuePush).not.toHaveBeenCalled();
  });

  it('rejects a missing header with no detail', async () => {
    const response = await handler(request({ action: 'run', input: runInput() }, { token: null }));
    expect([401, 403]).toContain(response.statusCode);
    expect(response.body).toBe('');
    expect(mocks.queuePush).not.toHaveBeenCalled();
  });

  it('rejects a mismatched token with no detail and never echoes the token', async () => {
    const wrong = 'wrong-token-value';
    const response = await handler(request({ action: 'run', input: runInput() }, { token: wrong }));
    expect([401, 403]).toContain(response.statusCode);
    expect(response.body).toBe('');
    expect(response.body).not.toContain(wrong);
    expect(response.body).not.toContain(TOKEN);
    expect(mocks.queuePush).not.toHaveBeenCalled();
  });

  it('enqueues an evaluation job and returns 202 queued without running it inline', async () => {
    const response = await handler(request({ action: 'run', input: runInput() }));

    expect(response.statusCode).toBe(202);
    const body = JSON.parse(response.body) as { jobId: string; status: string };
    expect(body.status).toBe('queued');
    expect(body.jobId).toEqual(expect.any(String));
    expect(body.jobId.length).toBeGreaterThan(0);

    expect(mocks.runEvaluation).not.toHaveBeenCalled();
    expect(mocks.queuePush).toHaveBeenCalledTimes(1);
    expect(mocks.queuePush).toHaveBeenCalledWith({
      body: { jobId: body.jobId, input: runInput() },
    });
    expect(mocks.kvsSet).toHaveBeenCalledWith(
      evaluationJobStorageKey(body.jobId),
      expect.objectContaining({ jobId: body.jobId, status: 'queued' }),
    );
  });

  it('accepts the input fields beside action and strips action before validation', async () => {
    const response = await handler(request({ action: 'run', ...runInput() }));

    expect(response.statusCode).toBe(202);
    const body = JSON.parse(response.body) as { jobId: string };
    expect(mocks.queuePush).toHaveBeenCalledWith({
      body: { jobId: body.jobId, input: runInput() },
    });
  });

  it('rejects an invalid run input with a typed validation error and enqueues nothing', async () => {
    const response = await handler(
      request({ action: 'run', input: runInput({ capability: 'not_a_capability' }) }),
    );

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body) as { code: string; details?: unknown[] };
    expect(body.code).toBe('VALIDATION_ERROR');
    expect(body.details).toEqual(expect.any(Array));
    expect(mocks.queuePush).not.toHaveBeenCalled();
    expect(mocks.kvsSet).not.toHaveBeenCalled();
    expect(mocks.runEvaluation).not.toHaveBeenCalled();
  });

  it('fails closed with a typed error when the queue cannot be created', async () => {
    queueControl.failCreate = true;

    const response = await handler(request({ action: 'run', input: runInput() }));

    expect(response.statusCode).toBe(503);
    expect(JSON.parse(response.body)).toMatchObject({ code: 'DEPENDENCY_UNAVAILABLE' });
    expect(mocks.queuePush).not.toHaveBeenCalled();
    expect(mocks.kvsSet).not.toHaveBeenCalled();
    expect(mocks.runEvaluation).not.toHaveBeenCalled();
  });

  it('fails closed with a typed error and records an error state when the queue push fails', async () => {
    queueControl.failPush = true;

    const response = await handler(request({ action: 'run', input: runInput() }));

    expect(response.statusCode).toBe(503);
    expect(JSON.parse(response.body)).toMatchObject({ code: 'DEPENDENCY_UNAVAILABLE' });
    const errorWrite = mocks.kvsSet.mock.calls.find(
      (call) => (call[1] as EvaluationJobState | undefined)?.status === 'error',
    );
    expect(errorWrite).toBeDefined();
    expect(errorWrite?.[1]).toMatchObject({
      status: 'error',
      error: { code: 'DEPENDENCY_UNAVAILABLE' },
    });
  });

  it('ingests human evaluation scores and returns the unwrapped service result', async () => {
    const value = {
      evaluationGroupId: 'evalgroup-1',
      capability: 'assessment_drafting',
      status: 'pass',
      runs: [],
      duplicate: false,
    };
    mocks.ingestEvaluationScores.mockResolvedValue({ ok: true, value });

    const response = await handler(request({ action: 'ingest', input: ingestInput() }));

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual(value);
    expect(mocks.ingestEvaluationScores).toHaveBeenCalledWith(ingestInput());
  });

  it('rejects invalid ingest input with a typed validation error and does not call the service', async () => {
    const response = await handler(
      request({ action: 'ingest', input: ingestInput({ sheets: [] }) }),
    );

    expect(response.statusCode).toBe(400);
    expect(JSON.parse(response.body)).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(mocks.ingestEvaluationScores).not.toHaveBeenCalled();
  });

  it('reads the evaluation run artifact by runId from KVS and returns it', async () => {
    mocks.kvsGet.mockResolvedValue(ARTIFACT);

    const response = await handler(request({ action: 'artifact', input: { runId: 'eval-run-1' } }));

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual(ARTIFACT);
    expect(mocks.kvsGet).toHaveBeenCalledWith('evaluation:run:eval-run-1');
  });

  it('returns job state for a queued or running job when queried by jobId', async () => {
    const running: EvaluationJobState = {
      jobId: 'evaljob-1',
      status: 'running',
      startedAt: '2026-12-19T09:00:00.000Z',
      updatedAt: '2026-12-19T09:00:00.000Z',
    };
    mocks.kvsGet.mockResolvedValue(running);

    const response = await handler(
      request({ action: 'artifact', input: { jobId: 'evaljob-1' } }),
    );

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual(running);
    expect(mocks.kvsGet).toHaveBeenCalledWith(evaluationJobStorageKey('evaljob-1'));
    expect(mocks.kvsGet).toHaveBeenCalledTimes(1);
  });

  it('returns the artifact for a complete job queried by jobId', async () => {
    mocks.kvsGet.mockResolvedValueOnce(jobComplete()).mockResolvedValueOnce(ARTIFACT);

    const response = await handler(
      request({ action: 'artifact', input: { jobId: 'evaljob-1' } }),
    );

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual(ARTIFACT);
    expect(mocks.kvsGet).toHaveBeenNthCalledWith(1, evaluationJobStorageKey('evaljob-1'));
    expect(mocks.kvsGet).toHaveBeenNthCalledWith(2, 'evaluation:run:eval-run-1');
  });

  it('returns a terminal error job state queried by jobId', async () => {
    const failed: EvaluationJobState = {
      jobId: 'evaljob-2',
      status: 'error',
      error: { code: 'RATE_LIMITED', message: 'Evaluation run rate limit exceeded.' },
      updatedAt: '2026-12-19T09:00:00.000Z',
    };
    mocks.kvsGet.mockResolvedValue(failed);

    const response = await handler(
      request({ action: 'artifact', input: { jobId: 'evaljob-2' } }),
    );

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual(failed);
  });

  it('returns NOT_FOUND for an unknown jobId', async () => {
    mocks.kvsGet.mockResolvedValue(undefined);

    const response = await handler(
      request({ action: 'artifact', input: { jobId: 'evaljob-missing' } }),
    );

    expect(response.statusCode).toBe(404);
    expect(JSON.parse(response.body)).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('rejects an invalid artifact request and an unknown action with typed validation errors', async () => {
    const invalidArtifact = await handler(request({ action: 'artifact', input: {} }));
    expect(invalidArtifact.statusCode).toBe(400);
    expect(JSON.parse(invalidArtifact.body)).toMatchObject({ code: 'VALIDATION_ERROR' });

    const bothIds = await handler(
      request({ action: 'artifact', input: { runId: 'eval-run-1', jobId: 'evaljob-1' } }),
    );
    expect(bothIds.statusCode).toBe(400);
    expect(JSON.parse(bothIds.body)).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(mocks.kvsGet).not.toHaveBeenCalled();

    const unknownAction = await handler(request({ action: 'delete', input: {} }));
    expect(unknownAction.statusCode).toBe(400);
    expect(JSON.parse(unknownAction.body)).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('returns a typed NOT_FOUND error when the run artifact does not exist', async () => {
    mocks.kvsGet.mockResolvedValue(undefined);

    const response = await handler(
      request({ action: 'artifact', input: { runId: 'eval-missing' } }),
    );

    expect(response.statusCode).toBe(404);
    expect(JSON.parse(response.body)).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('never logs or forwards the token in responses, queued input, or emitted output', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const okResponse = await handler(request({ action: 'run', input: runInput() }));
      const deniedResponse = await handler(
        request({ action: 'run', input: runInput() }, { token: 'wrong-token' }),
      );
      const invalidAction = await handler(request({ action: 'bogus', input: {} }));

      expect(okResponse.body).not.toContain(TOKEN);
      expect(deniedResponse.body).not.toContain(TOKEN);
      expect(invalidAction.body).not.toContain(TOKEN);

      const forwarded = JSON.stringify(mocks.queuePush.mock.calls);
      expect(forwarded).not.toContain(TOKEN);
      expect(forwarded).not.toContain('wrong-token');

      const emitted = [
        ...stdout.mock.calls.map((call) => String(call[0] ?? '')),
        ...stderr.mock.calls.map((call) => String(call[0] ?? '')),
        ...consoleLog.mock.calls.flat().map(String),
        ...consoleError.mock.calls.flat().map(String),
      ].join('\n');
      expect(emitted).not.toContain(TOKEN);
      expect(emitted).not.toContain('wrong-token');
    } finally {
      stdout.mockRestore();
      stderr.mockRestore();
      consoleLog.mockRestore();
      consoleError.mockRestore();
    }
  });
});
