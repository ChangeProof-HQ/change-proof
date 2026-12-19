// @vitest-environment node
/**
 * Token-gated admin evaluation webtrigger tests.
 * Specs: architecture.md (Analytics and Evaluation Service; gated, audited admin
 *        actions), NFR-025..NFR-027, evals/AGENTS.md (reproducible, immutable
 *        artifacts), issue #242.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  runEvaluation: vi.fn(),
  ingestEvaluationScores: vi.fn(),
  kvsGet: vi.fn(),
}));

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: mocks.kvsGet,
    set: vi.fn(),
    delete: vi.fn(),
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

describe('admin evaluation webtrigger', () => {
  beforeEach(() => {
    process.env[EVAL_ADMIN_TOKEN_ENV] = TOKEN;
    mocks.runEvaluation.mockReset();
    mocks.ingestEvaluationScores.mockReset();
    mocks.kvsGet.mockReset();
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
    expect(mocks.runEvaluation).not.toHaveBeenCalled();
  });

  it('rejects a missing header with no detail', async () => {
    const response = await handler(request({ action: 'run', input: runInput() }, { token: null }));
    expect([401, 403]).toContain(response.statusCode);
    expect(response.body).toBe('');
    expect(mocks.runEvaluation).not.toHaveBeenCalled();
  });

  it('rejects a mismatched token with no detail and never echoes the token', async () => {
    const wrong = 'wrong-token-value';
    const response = await handler(request({ action: 'run', input: runInput() }, { token: wrong }));
    expect([401, 403]).toContain(response.statusCode);
    expect(response.body).toBe('');
    expect(response.body).not.toContain(wrong);
    expect(response.body).not.toContain(TOKEN);
    expect(mocks.runEvaluation).not.toHaveBeenCalled();
  });

  it('runs an evaluation and returns the unwrapped service result', async () => {
    const value = {
      runId: 'eval-run-1',
      capability: 'assessment_drafting',
      datasetId: 'assessment-drafting',
      datasetVersion: '1.0.0',
      modelId: 'claude-sonnet-4-6',
      caseCount: 3,
      completedAt: '2026-12-19T09:00:00.000Z',
      duplicate: false,
    };
    mocks.runEvaluation.mockResolvedValue({ ok: true, value });

    const response = await handler(request({ action: 'run', input: runInput() }));

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual(value);
    expect(mocks.runEvaluation).toHaveBeenCalledTimes(1);
    expect(mocks.runEvaluation).toHaveBeenCalledWith(runInput());
  });

  it('accepts the input fields beside action and strips action before validation', async () => {
    mocks.runEvaluation.mockResolvedValue({
      ok: true,
      value: { runId: 'eval-run-1', capability: 'assessment_drafting' },
    });

    const response = await handler(request({ action: 'run', ...runInput() }));

    expect(response.statusCode).toBe(200);
    expect(mocks.runEvaluation).toHaveBeenCalledWith(runInput());
  });

  it('rejects an invalid run input with a typed validation error and does not call the service', async () => {
    const response = await handler(
      request({ action: 'run', input: runInput({ capability: 'not_a_capability' }) }),
    );

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body) as { code: string; details?: unknown[] };
    expect(body.code).toBe('VALIDATION_ERROR');
    expect(body.details).toEqual(expect.any(Array));
    expect(mocks.runEvaluation).not.toHaveBeenCalled();
  });

  it('unwraps a typed service error from runEvaluation', async () => {
    mocks.runEvaluation.mockResolvedValue({
      ok: false,
      error: { code: 'RATE_LIMITED', message: 'Evaluation run rate limit exceeded.' },
    });

    const response = await handler(request({ action: 'run', input: runInput() }));

    expect(response.statusCode).toBe(429);
    expect(JSON.parse(response.body)).toEqual({
      code: 'RATE_LIMITED',
      message: 'Evaluation run rate limit exceeded.',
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

  it('reads the evaluation run artifact from KVS and returns it', async () => {
    const artifact = {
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
    mocks.kvsGet.mockResolvedValue(artifact);

    const response = await handler(request({ action: 'artifact', input: { runId: 'eval-run-1' } }));

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual(artifact);
    expect(mocks.kvsGet).toHaveBeenCalledWith('evaluation:run:eval-run-1');
  });

  it('rejects an invalid artifact request and an unknown action with typed validation errors', async () => {
    const invalidArtifact = await handler(request({ action: 'artifact', input: {} }));
    expect(invalidArtifact.statusCode).toBe(400);
    expect(JSON.parse(invalidArtifact.body)).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(mocks.kvsGet).not.toHaveBeenCalled();

    const unknownAction = await handler(request({ action: 'delete', input: {} }));
    expect(unknownAction.statusCode).toBe(400);
    expect(JSON.parse(unknownAction.body)).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('returns a typed NOT_FOUND error when the artifact does not exist', async () => {
    mocks.kvsGet.mockResolvedValue(undefined);

    const response = await handler(
      request({ action: 'artifact', input: { runId: 'eval-missing' } }),
    );

    expect(response.statusCode).toBe(404);
    expect(JSON.parse(response.body)).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('never logs or forwards the token in responses, service input, or emitted output', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.runEvaluation.mockResolvedValue({
      ok: true,
      value: { runId: 'eval-run-1', capability: 'assessment_drafting' },
    });

    try {
      const okResponse = await handler(request({ action: 'run', input: runInput() }));
      const deniedResponse = await handler(
        request({ action: 'run', input: runInput() }, { token: 'wrong-token' }),
      );
      const invalidAction = await handler(request({ action: 'bogus', input: {} }));

      expect(okResponse.body).not.toContain(TOKEN);
      expect(deniedResponse.body).not.toContain(TOKEN);
      expect(invalidAction.body).not.toContain(TOKEN);

      const forwarded = JSON.stringify(mocks.runEvaluation.mock.calls);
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
