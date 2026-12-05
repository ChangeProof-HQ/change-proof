// @vitest-environment node
/**
 * Unit tests for the Forge-hosted evaluation runner and human score ingestion.
 * Specs: architecture.md (Analytics and Evaluation Service), schema.md (EvaluationRun),
 *        NFR-025, NFR-026, NFR-027, evals/AGENTS.md, ADR-004.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAnalyticsService,
  findEvaluationDataset,
  type AnalyticsService,
  type EvaluationAuditPort,
  type EvaluationModelPort,
  type EvaluationRateLimitPort,
  type SqlDatabase,
  type SqlExecutor,
  type SqlParameter,
} from '../index';

const NOW = '2026-12-05T09:00:00.000Z';
const CLOUD = 'cloud-1';
const ACCOUNT = 'acc-admin';
const PINNED = 'claude-sonnet-4-6';

const DRAFTING_DATASET = findEvaluationDataset('assessment_drafting');
const QA_DATASET = findEvaluationDataset('agent_qa');
if (!DRAFTING_DATASET || !QA_DATASET) {
  throw new Error('Evaluation datasets are missing from the generated module.');
}
const DRAFTING_CASES = DRAFTING_DATASET.cases.map((datasetCase) => datasetCase.id);
const QA_CASES = QA_DATASET.cases.map((datasetCase) => datasetCase.id);
const DRAFTING_VERSION = DRAFTING_DATASET.version;
const DRAFTING_RUBRIC = DRAFTING_DATASET.rubricRevision;
const DRAFTING_METRIC = DRAFTING_DATASET.metricName;
const DRAFTING_THRESHOLD = DRAFTING_DATASET.threshold;
const QA_VERSION = QA_DATASET.version;
const QA_RUBRIC = QA_DATASET.rubricRevision;

function createSqliteTestDb(): { db: SqlDatabase; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  const migrationsDir = path.join(process.cwd(), 'migrations');
  for (const file of fs
    .readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    raw.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
  }

  const toParams = (params: readonly SqlParameter[]) =>
    params.map((value) => (typeof value === 'boolean' ? (value ? 1 : 0) : value));

  const executor: SqlExecutor = {
    async query<Row = Record<string, unknown>>(sql: string, params: readonly SqlParameter[]) {
      return { rows: raw.prepare(sql).all(...toParams(params)) as Row[] };
    },
    async execute(sql: string, params: readonly SqlParameter[]) {
      const info = raw.prepare(sql).run(...toParams(params));
      return { changes: Number(info.changes) };
    },
  };

  const db: SqlDatabase = {
    query: executor.query,
    execute: executor.execute,
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      raw.exec('BEGIN IMMEDIATE');
      try {
        const value = await fn(executor);
        raw.exec('COMMIT');
        return value;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
  };

  return { db, raw };
}

interface Harness {
  service: AnalyticsService;
  raw: DatabaseSync;
  artifacts: Map<string, unknown>;
  audit: {
    recordEvaluationEvent: ReturnType<typeof vi.fn>;
  };
  modelPort: {
    runCase: ReturnType<typeof vi.fn>;
  };
  rateLimiter: {
    consume: ReturnType<typeof vi.fn>;
  };
}

function createHarness(
  options: {
    auditOk?: boolean;
    allowed?: boolean;
  } = {},
): Harness {
  const { db, raw } = createSqliteTestDb();
  const artifacts = new Map<string, unknown>();

  const audit = {
    recordEvaluationEvent: vi.fn(async () =>
      options.auditOk === false
        ? {
            ok: false as const,
            error: { code: 'AUDIT_UNAVAILABLE' as const, message: 'audit unavailable' },
          }
        : { ok: true as const, value: { id: 'audit-event' } },
    ),
  };
  const modelPort = {
    runCase: vi.fn(async ({ datasetCase }: { datasetCase: { id: string } }) => ({
      response: {
        status: 'ok' as const,
        summary: `Response for ${datasetCase.id}`,
        findings: [],
        openQuestions: [],
        recommendedActions: [],
        modelId: PINNED,
        promptVersion: 'assessment-drafting-v1',
      },
      structuredValidation: { valid: true, reasons: [] },
      promptVersion: 'assessment-drafting-v1',
      latencyMs: 5,
    })),
  };
  const rateLimiter = {
    consume: vi.fn(async () => ({
      allowed: options.allowed !== false,
      retryAfterSeconds: options.allowed === false ? 30 : 0,
    })),
  };

  const service = createAnalyticsService({
    db,
    configPort: {
      async isAnalyticsEnabled() {
        return { ok: true, value: true };
      },
    },
    saltPort: {
      async getSalt() {
        return 'test-installation-salt';
      },
    },
    now: () => NOW,
    generateId: () => 'generated-id',
    evaluation: {
      pinnedModelId: PINNED,
      modelPort: modelPort as unknown as EvaluationModelPort,
      artifactStore: {
        async put(key, value) {
          if (artifacts.has(key)) return false;
          artifacts.set(key, value);
          return true;
        },
        async delete(key) {
          artifacts.delete(key);
        },
      },
      audit: audit as unknown as EvaluationAuditPort,
      rateLimiter: rateLimiter as unknown as EvaluationRateLimitPort,
    },
  });

  return { service, raw, artifacts, audit, modelPort, rateLimiter };
}

function runInput(overrides: Record<string, unknown> = {}) {
  return {
    cloudId: CLOUD,
    accountId: ACCOUNT,
    correlationId: 'corr-1',
    capability: 'assessment_drafting',
    idempotencyKey: 'run-1',
    ...overrides,
  };
}

function draftingScores(overrides: Record<string, number> = {}) {
  return DRAFTING_CASES.map((caseId) => ({
    caseId,
    reviewerRole: 'manufacturing_engineer',
    score: overrides[caseId] ?? 1,
  }));
}

function ingestInput(overrides: Record<string, unknown> = {}) {
  return {
    cloudId: CLOUD,
    accountId: ACCOUNT,
    correlationId: 'corr-1',
    capability: 'assessment_drafting',
    datasetVersion: DRAFTING_VERSION,
    rubricRevision: DRAFTING_RUBRIC,
    scores: draftingScores(),
    idempotencyKey: 'ingest-1',
    ...overrides,
  };
}

function evaluationRuns(raw: DatabaseSync) {
  return raw
    .prepare(
      'SELECT id, model_id, capability, dataset_version, case_count, pass_count, metric_name, metric_value, threshold, status, run_by, notes FROM evaluation_run ORDER BY id',
    )
    .all() as Array<Record<string, unknown>>;
}

describe('Forge-hosted evaluation runner', () => {
  let harness: Harness;

  beforeEach(() => {
    harness = createHarness();
  });

  it('records every case response and writes no EvaluationRun', async () => {
    const result = await harness.service.runEvaluation(runInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.modelId).toBe(PINNED);
    expect(result.value.caseCount).toBe(DRAFTING_CASES.length);
    expect(result.value.datasetVersion).toBe(DRAFTING_VERSION);
    expect(result.value.runId).toMatch(/^eval-/);
    expect(result.value).not.toHaveProperty('status');

    const artifact = harness.artifacts.get(`evaluation:run:${result.value.runId}`) as {
      nfrStatusClaimed: boolean;
      cases: Array<{ caseId: string; structuredValidation: { valid: boolean } }>;
    };
    expect(artifact.nfrStatusClaimed).toBe(false);
    expect(artifact.cases).toHaveLength(DRAFTING_CASES.length);
    expect(artifact.cases[0]?.structuredValidation.valid).toBe(true);
    expect(harness.modelPort.runCase).toHaveBeenCalledTimes(DRAFTING_CASES.length);
    expect(evaluationRuns(harness.raw)).toHaveLength(0);
    expect(harness.audit.recordEvaluationEvent).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'evaluation_run', targetId: result.value.runId }),
    );
  });

  it('rejects a model id other than the pin without invoking the model', async () => {
    const result = await harness.service.runEvaluation(
      runInput({ modelId: 'claude-opus-4-1', idempotencyKey: 'run-wrong-model' }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('VALIDATION_ERROR');
      expect(result.error.message).toContain(PINNED);
    }
    expect(harness.modelPort.runCase).not.toHaveBeenCalled();
    expect(harness.artifacts.size).toBe(0);
    expect(evaluationRuns(harness.raw)).toHaveLength(0);
  });

  it('rejects an unknown dataset version', async () => {
    const result = await harness.service.runEvaluation(
      runInput({ datasetVersion: '9.9.9', idempotencyKey: 'run-unknown-version' }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('VALIDATION_ERROR');
    expect(harness.modelPort.runCase).not.toHaveBeenCalled();
  });

  it('is rate limited without invoking the model', async () => {
    harness = createHarness({ allowed: false });
    const result = await harness.service.runEvaluation(runInput({ idempotencyKey: 'run-limited' }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('RATE_LIMITED');
    expect(harness.modelPort.runCase).not.toHaveBeenCalled();
    expect(harness.artifacts.size).toBe(0);
  });

  it('replays an identical idempotency key without a second artifact or audit event', async () => {
    const first = await harness.service.runEvaluation(runInput());
    const second = await harness.service.runEvaluation(runInput());
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(second.value.runId).toBe(first.value.runId);
      expect(second.value.duplicate).toBe(true);
    }
    expect(harness.artifacts.size).toBe(1);
    expect(harness.audit.recordEvaluationEvent).toHaveBeenCalledTimes(1);
  });

  it('records a failed structured validation result without claiming NFR status', async () => {
    harness = createHarness();
    harness.modelPort.runCase.mockResolvedValueOnce({
      response: { status: 'fallback', summary: 'Draft unavailable. Continue manually.' },
      structuredValidation: { valid: false, reasons: ['invalid_output'] },
      promptVersion: 'assessment-drafting-v1',
      latencyMs: 1,
    });

    const result = await harness.service.runEvaluation(runInput({ idempotencyKey: 'run-invalid' }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const artifact = harness.artifacts.get(`evaluation:run:${result.value.runId}`) as {
      cases: Array<{ structuredValidation: { valid: boolean; reasons: string[] } }>;
    };
    expect(artifact.cases[0]?.structuredValidation).toEqual({
      valid: false,
      reasons: ['invalid_output'],
    });
    expect(evaluationRuns(harness.raw)).toHaveLength(0);
  });
});

describe('Human score ingestion', () => {
  let harness: Harness;

  beforeEach(() => {
    harness = createHarness();
  });

  it('writes exactly one passing EvaluationRun and audits it', async () => {
    const result = await harness.service.ingestEvaluationScores(ingestInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value).toMatchObject({
      capability: 'assessment_drafting',
      datasetVersion: DRAFTING_VERSION,
      caseCount: DRAFTING_CASES.length,
      passCount: DRAFTING_CASES.length,
      metricName: DRAFTING_METRIC,
      metricValue: 1,
      threshold: DRAFTING_THRESHOLD,
      status: 'pass',
      duplicate: false,
    });

    const rows = evaluationRuns(harness.raw);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      model_id: PINNED,
      capability: 'assessment_drafting',
      dataset_version: DRAFTING_VERSION,
      case_count: DRAFTING_CASES.length,
      pass_count: DRAFTING_CASES.length,
      metric_name: DRAFTING_METRIC,
      metric_value: 1,
      threshold: DRAFTING_THRESHOLD,
      status: 'pass',
      run_by: ACCOUNT,
    });
    expect(String(rows[0]?.notes)).toContain('rubric=rubric-drafting-v1');
    expect(harness.audit.recordEvaluationEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'evaluation_scores_ingested',
        targetId: result.value.evaluationRunId,
      }),
      expect.anything(),
    );
  });

  it('computes a failing metric below the NFR threshold', async () => {
    const failingCase = DRAFTING_CASES[DRAFTING_CASES.length - 1] ?? 'missing-case';
    const result = await harness.service.ingestEvaluationScores(
      ingestInput({
        scores: draftingScores({ [failingCase]: 0 }),
        idempotencyKey: 'ingest-fail',
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const expectedPassCount = DRAFTING_CASES.length - 1;
    const expectedMetric = Number((expectedPassCount / DRAFTING_CASES.length).toFixed(4));
    expect(result.value.passCount).toBe(expectedPassCount);
    expect(result.value.metricValue).toBe(expectedMetric);
    expect(result.value.status).toBe('fail');
    expect(evaluationRuns(harness.raw)[0]).toMatchObject({
      status: 'fail',
      pass_count: expectedPassCount,
    });
  });

  it('rejects a duplicated reviewer score without writing a run', async () => {
    const scores = [...draftingScores(), draftingScores()[0]];
    const result = await harness.service.ingestEvaluationScores(
      ingestInput({ scores, idempotencyKey: 'ingest-duplicate' }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('VALIDATION_ERROR');
      expect(result.error.details?.some((detail) => detail.message.includes('Duplicate'))).toBe(
        true,
      );
    }
    expect(evaluationRuns(harness.raw)).toHaveLength(0);
    expect(harness.audit.recordEvaluationEvent).not.toHaveBeenCalled();
  });

  it('rejects a missing required reviewer score instead of inferring it', async () => {
    const result = await harness.service.ingestEvaluationScores(
      ingestInput({
        capability: 'agent_qa',
        datasetVersion: QA_VERSION,
        rubricRevision: QA_RUBRIC,
        scores: QA_CASES.map((caseId) => ({
          caseId,
          reviewerRole: 'quality_manager',
          score: 1,
        })),
        idempotencyKey: 'ingest-missing-role',
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('VALIDATION_ERROR');
      expect(
        result.error.details?.some((detail) => detail.message.includes('manufacturing_engineer')),
      ).toBe(true);
    }
    expect(evaluationRuns(harness.raw)).toHaveLength(0);
  });

  it('accepts a complete two-role agent-qa sheet only when every role clears the bar', async () => {
    const input = (scores: Array<{ caseId: string; reviewerRole: string; score: number }>) =>
      ingestInput({
        capability: 'agent_qa',
        datasetVersion: QA_VERSION,
        rubricRevision: QA_RUBRIC,
        scores,
        idempotencyKey: 'ingest-qa',
      });

    const complete = QA_CASES.flatMap((caseId) => [
      { caseId, reviewerRole: 'quality_manager', score: 1 },
      { caseId, reviewerRole: 'manufacturing_engineer', score: 1 },
    ]);
    const passed = await harness.service.ingestEvaluationScores(input(complete));
    expect(passed.ok).toBe(true);
    if (passed.ok) expect(passed.value.status).toBe('pass');

    const lowCase = QA_CASES[0] ?? 'missing-case';
    const oneLowRole = complete.map((entry) =>
      entry.caseId === lowCase && entry.reviewerRole === 'manufacturing_engineer'
        ? { ...entry, score: 0.5 }
        : entry,
    );
    const failed = await harness.service.ingestEvaluationScores(
      input(oneLowRole.map((entry) => ({ ...entry }))),
    );
    expect(failed.ok).toBe(true);
    if (failed.ok) {
      expect(failed.value.passCount).toBe(QA_CASES.length - 1);
      expect(failed.value.status).toBe('fail');
    }
  });

  it('rejects an unknown case id and a rubric revision mismatch', async () => {
    const unknownCase = await harness.service.ingestEvaluationScores(
      ingestInput({
        scores: [
          ...draftingScores(),
          { caseId: 'not-a-case', reviewerRole: 'manufacturing_engineer', score: 1 },
        ],
        idempotencyKey: 'ingest-unknown-case',
      }),
    );
    expect(unknownCase.ok).toBe(false);

    const wrongRubric = await harness.service.ingestEvaluationScores(
      ingestInput({ rubricRevision: 'rubric-other', idempotencyKey: 'ingest-wrong-rubric' }),
    );
    expect(wrongRubric.ok).toBe(false);
    if (!wrongRubric.ok) expect(wrongRubric.error.code).toBe('VALIDATION_ERROR');
  });

  it('keeps one EvaluationRun and one audit event for an identical replay', async () => {
    const first = await harness.service.ingestEvaluationScores(ingestInput());
    const second = await harness.service.ingestEvaluationScores(ingestInput());
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(second.value.evaluationRunId).toBe(first.value.evaluationRunId);
      expect(second.value.duplicate).toBe(true);
    }
    expect(evaluationRuns(harness.raw)).toHaveLength(1);
    expect(harness.audit.recordEvaluationEvent).toHaveBeenCalledTimes(1);
  });

  it('rolls back the EvaluationRun when the audit append fails', async () => {
    harness = createHarness({ auditOk: false });
    const result = await harness.service.ingestEvaluationScores(
      ingestInput({ idempotencyKey: 'ingest-audit-fail' }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('AUDIT_UNAVAILABLE');
    expect(evaluationRuns(harness.raw)).toHaveLength(0);
  });

  it('rejects a non-pinned model id', async () => {
    const result = await harness.service.ingestEvaluationScores(
      ingestInput({ modelId: 'claude-opus-4-1', idempotencyKey: 'ingest-wrong-model' }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('VALIDATION_ERROR');
    expect(evaluationRuns(harness.raw)).toHaveLength(0);
  });

  it('is rate limited before writing a run', async () => {
    harness = createHarness({ allowed: false });
    const result = await harness.service.ingestEvaluationScores(
      ingestInput({ idempotencyKey: 'ingest-limited' }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('RATE_LIMITED');
    expect(evaluationRuns(harness.raw)).toHaveLength(0);
    expect(harness.audit.recordEvaluationEvent).not.toHaveBeenCalled();
  });
});
