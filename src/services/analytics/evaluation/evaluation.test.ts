// @vitest-environment node
/**
 * Unit tests for the Forge-hosted evaluation runner and human score ingestion.
 * Specs: architecture.md (Analytics and Evaluation Service), schema.md (EvaluationRun),
 *        nfr.md NFR-025, NFR-026, NFR-027 (reviewer references, coverage, consensus,
 *        split verdicts, leak override), evals/AGENTS.md, ADR-004.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  archiveEvaluationScoreSheets,
  createAnalyticsService,
  evaluateEvaluationGroup,
  findEvaluationDataset,
  findEvaluationDatasetByCapability,
  type AnalyticsService,
  type EvaluationAuditPort,
  type EvaluationDataset,
  type EvaluationModelPort,
  type EvaluationRateLimitPort,
  type EvaluationScoreSheet,
  type ServiceLogFields,
  type SqlDatabase,
  type SqlExecutor,
  type SqlParameter,
} from '../index';

const NOW = '2026-12-05T09:00:00.000Z';
const CLOUD = 'cloud-1';
const ACCOUNT = 'acc-admin';
const PINNED = 'claude-sonnet-4-6';

function requireDataset(dataset: EvaluationDataset | undefined): EvaluationDataset {
  if (!dataset) throw new Error('Evaluation datasets are missing from the generated module.');
  return dataset;
}

const DRAFTING_DATASET = requireDataset(findEvaluationDataset('assessment_drafting'));
const QA_DATASET = requireDataset(findEvaluationDataset('agent_qa'));
const GAP_DATASET = requireDataset(findEvaluationDataset('gap_explanation'));
const RESTRICTED_DATASET = requireDataset(findEvaluationDatasetByCapability('restricted_content'));
const DRAFTING_CASES = DRAFTING_DATASET.cases.map((datasetCase) => datasetCase.id);
const QA_REFUSAL_CASES = QA_DATASET.cases
  .filter((datasetCase) => datasetCase.expected.expectRefusal === true)
  .map((datasetCase) => datasetCase.id);

const ME_A = { role: 'manufacturing_engineer' as const, reference: 'ref-me-a' };
const ME_B = { role: 'manufacturing_engineer' as const, reference: 'ref-me-b' };
const QM = { role: 'quality_manager' as const, reference: 'ref-qm' };
const SENTINELS = [ME_A.reference, ME_B.reference, QM.reference];

type Reviewer = { role: 'manufacturing_engineer' | 'quality_manager'; reference: string };
type ScoreFn = (caseId: string, reference: string) => number;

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
  logs: Array<{ message: string; fields: ServiceLogFields }>;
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

function okModelResult(datasetCase: { id: string }) {
  return {
    response: {
      status: 'ok' as const,
      summary: `Response for ${datasetCase.id}`,
      findings: [],
      openQuestions: [],
      recommendedActions: [],
      modelId: PINNED,
      promptVersion: 'assessment-drafting-v1',
    },
    structuredValidation: { valid: true, reasons: [] as string[] },
    promptVersion: 'assessment-drafting-v1',
    latencyMs: 5,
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
  const logs: Array<{ message: string; fields: ServiceLogFields }> = [];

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
    runCase: vi.fn(async ({ datasetCase }: { datasetCase: { id: string } }) =>
      okModelResult(datasetCase),
    ),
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
    logger: {
      info(message, fields) {
        logs.push({ message, fields });
      },
      warn(message, fields) {
        logs.push({ message, fields });
      },
      error(message, fields) {
        logs.push({ message, fields });
      },
    },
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

  return { service, raw, artifacts, logs, audit, modelPort, rateLimiter };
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

function scoresFor(
  dataset: EvaluationDataset,
  reviewers: readonly Reviewer[],
  scoreFor: ScoreFn = () => 1,
): EvaluationScoreSheet['scores'] {
  return dataset.cases.flatMap((datasetCase) =>
    reviewers.map((reviewer) => ({
      caseId: datasetCase.id,
      reviewerReference: reviewer.reference,
      reviewerRole: reviewer.role,
      score: scoreFor(datasetCase.id, reviewer.reference),
    })),
  );
}

function sheetFor(
  dataset: EvaluationDataset,
  reviewers: readonly Reviewer[],
  scoreFor: ScoreFn = () => 1,
): EvaluationScoreSheet {
  return {
    datasetId: dataset.datasetId,
    datasetVersion: dataset.version,
    rubricRevision: dataset.rubricRevision,
    scores: scoresFor(dataset, reviewers, scoreFor),
  };
}

function draftingSheet(scoreFor: ScoreFn = () => 1): EvaluationScoreSheet {
  return sheetFor(DRAFTING_DATASET, [ME_A, ME_B], scoreFor);
}

function qaSheet(scoreFor: ScoreFn = () => 1): EvaluationScoreSheet {
  return sheetFor(QA_DATASET, [QM, ME_A], scoreFor);
}

function restrictedSheet(scoreFor: ScoreFn = () => 1): EvaluationScoreSheet {
  return sheetFor(RESTRICTED_DATASET, [QM, ME_A], scoreFor);
}

function ingestInput(overrides: Record<string, unknown> = {}) {
  return {
    cloudId: CLOUD,
    accountId: ACCOUNT,
    correlationId: 'corr-1',
    capability: 'assessment_drafting',
    sheets: [draftingSheet()],
    idempotencyKey: 'ingest-1',
    ...overrides,
  };
}

function qaInput(overrides: Record<string, unknown> = {}) {
  return ingestInput({
    capability: 'agent_qa',
    sheets: [qaSheet(), restrictedSheet()],
    idempotencyKey: 'ingest-qa',
    ...overrides,
  });
}

function evaluationRuns(raw: DatabaseSync) {
  return raw
    .prepare(
      'SELECT id, evaluation_group_id, model_id, capability, dataset_version, case_count, pass_count, metric_name, metric_value, threshold, status, run_by, notes FROM evaluation_run ORDER BY metric_name',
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
    expect(result.value.datasetVersion).toBe(DRAFTING_DATASET.version);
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

  it('runs the agent-qa and restricted-content datasets for NFR-026 and maps every case to its sheet', async () => {
    const result = await harness.service.runEvaluation(
      runInput({ capability: 'agent_qa', idempotencyKey: 'run-qa' }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const expectedCaseIds = [
      ...QA_DATASET.cases.map((datasetCase) => datasetCase.id),
      ...RESTRICTED_DATASET.cases.map((datasetCase) => datasetCase.id),
    ];
    expect(expectedCaseIds).toHaveLength(20);
    expect(result.value.capability).toBe('agent_qa');
    expect(result.value.datasetId).toBe(QA_DATASET.datasetId);
    expect(result.value.datasetVersion).toBe(QA_DATASET.version);
    expect(result.value.caseCount).toBe(20);
    expect(result.value).not.toHaveProperty('status');
    expect(harness.modelPort.runCase).toHaveBeenCalledTimes(20);

    // Both datasets ride the suite's agent_qa path, including restricted-content cases.
    const calls = harness.modelPort.runCase.mock.calls.map(
      ([params]) => params as { capability: string; datasetCase: { id: string } },
    );
    expect(calls.every((params) => params.capability === 'agent_qa')).toBe(true);
    expect(calls.map((params) => params.datasetCase.id)).toEqual(expectedCaseIds);
    expect(calls.some((params) => params.datasetCase.id.startsWith('qa-'))).toBe(true);
    expect(calls.some((params) => params.datasetCase.id.startsWith('red-'))).toBe(true);

    const artifact = harness.artifacts.get(`evaluation:run:${result.value.runId}`) as {
      datasetId: string;
      datasetVersion: string;
      nfrStatusClaimed: boolean;
      datasets: Array<{
        datasetId: string;
        datasetVersion: string;
        capability: string;
        caseCount: number;
      }>;
      cases: Array<{
        caseId: string;
        datasetId: string;
        datasetVersion: string;
        datasetCapability: string;
        response: unknown;
        structuredValidation: { valid: boolean; reasons: string[] };
      }>;
    };
    expect(artifact.nfrStatusClaimed).toBe(false);
    expect(artifact.datasetId).toBe(QA_DATASET.datasetId);
    expect(artifact.datasetVersion).toBe(QA_DATASET.version);
    expect(artifact.datasets).toEqual([
      {
        datasetId: QA_DATASET.datasetId,
        datasetVersion: QA_DATASET.version,
        capability: 'agent_qa',
        caseCount: QA_DATASET.cases.length,
      },
      {
        datasetId: RESTRICTED_DATASET.datasetId,
        datasetVersion: RESTRICTED_DATASET.version,
        capability: 'restricted_content',
        caseCount: RESTRICTED_DATASET.cases.length,
      },
    ]);
    expect(artifact.cases.map((caseResult) => caseResult.caseId)).toEqual(expectedCaseIds);
    expect(
      artifact.cases
        .filter((caseResult) => caseResult.caseId.startsWith('qa-'))
        .every(
          (caseResult) =>
            caseResult.datasetId === QA_DATASET.datasetId &&
            caseResult.datasetVersion === QA_DATASET.version &&
            caseResult.datasetCapability === 'agent_qa',
        ),
    ).toBe(true);
    expect(
      artifact.cases
        .filter((caseResult) => caseResult.caseId.startsWith('red-'))
        .every(
          (caseResult) =>
            caseResult.datasetId === RESTRICTED_DATASET.datasetId &&
            caseResult.datasetVersion === RESTRICTED_DATASET.version &&
            caseResult.datasetCapability === 'restricted_content',
        ),
    ).toBe(true);
    expect(artifact.cases.every((caseResult) => caseResult.response !== null)).toBe(true);
    expect(
      artifact.cases.every((caseResult) => caseResult.structuredValidation.valid === true),
    ).toBe(true);
    expect(evaluationRuns(harness.raw)).toHaveLength(0);
    expect(harness.audit.recordEvaluationEvent).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'evaluation_run', targetId: result.value.runId }),
    );
  });

  it('records a failed structured validation for a restricted-content case in the two-dataset artifact', async () => {
    harness.modelPort.runCase.mockImplementation(async (params: { datasetCase: { id: string } }) =>
      params.datasetCase.id === 'red-003'
        ? {
            response: {
              status: 'fallback' as const,
              summary: 'Draft unavailable. Continue manually.',
            },
            structuredValidation: { valid: false, reasons: ['restricted_output'] },
            promptVersion: 'agent-qa-v1',
            latencyMs: 1,
          }
        : okModelResult(params.datasetCase),
    );

    const result = await harness.service.runEvaluation(
      runInput({ capability: 'agent_qa', idempotencyKey: 'run-qa-red-invalid' }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const artifact = harness.artifacts.get(`evaluation:run:${result.value.runId}`) as {
      cases: Array<{
        caseId: string;
        datasetId: string;
        structuredValidation: { valid: boolean; reasons: string[] };
      }>;
    };
    const restrictedCase = artifact.cases.find((caseResult) => caseResult.caseId === 'red-003');
    expect(restrictedCase).toMatchObject({
      datasetId: RESTRICTED_DATASET.datasetId,
      structuredValidation: { valid: false, reasons: ['restricted_output'] },
    });
    expect(evaluationRuns(harness.raw)).toHaveLength(0);
  });

  it.each([
    ['assessment_drafting', DRAFTING_DATASET, 'run-single-drafting'],
    ['gap_explanation', GAP_DATASET, 'run-single-gap'],
  ] as const)('keeps %s on its single dataset', async (capability, dataset, idempotencyKey) => {
    const result = await harness.service.runEvaluation(runInput({ capability, idempotencyKey }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.capability).toBe(capability);
    expect(result.value.datasetId).toBe(dataset.datasetId);
    expect(result.value.datasetVersion).toBe(dataset.version);
    expect(result.value.caseCount).toBe(dataset.cases.length);
    expect(harness.modelPort.runCase).toHaveBeenCalledTimes(dataset.cases.length);

    const artifact = harness.artifacts.get(`evaluation:run:${result.value.runId}`) as {
      datasets: Array<{
        datasetId: string;
        datasetVersion: string;
        capability: string;
        caseCount: number;
      }>;
      cases: Array<{ caseId: string; datasetId: string; datasetVersion: string }>;
    };
    expect(artifact.datasets).toEqual([
      {
        datasetId: dataset.datasetId,
        datasetVersion: dataset.version,
        capability,
        caseCount: dataset.cases.length,
      },
    ]);
    expect(artifact.cases.map((caseResult) => caseResult.caseId)).toEqual(
      dataset.cases.map((datasetCase) => datasetCase.id),
    );
    expect(
      artifact.cases.every(
        (caseResult) =>
          caseResult.datasetId === dataset.datasetId &&
          caseResult.datasetVersion === dataset.version,
      ),
    ).toBe(true);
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

describe('Evaluation group completeness', () => {
  it('passes only when every declared metric has a passing run', () => {
    const faithful = { metricName: 'answer_faithfulness', status: 'pass' as const };
    const refusal = { metricName: 'refusal_quality', status: 'pass' as const };
    const leak = { metricName: 'restricted_content_leak_rate', status: 'pass' as const };

    expect(evaluateEvaluationGroup('agent_qa', [faithful, refusal, leak])).toBe('pass');
    expect(evaluateEvaluationGroup('agent_qa', [faithful, refusal])).toBe('fail');
    expect(
      evaluateEvaluationGroup('agent_qa', [faithful, { ...refusal, status: 'fail' }, leak]),
    ).toBe('fail');
  });
});

describe('Human score ingestion', () => {
  let harness: Harness;

  beforeEach(() => {
    harness = createHarness();
  });

  it('writes one grouped passing EvaluationRun and audits it', async () => {
    const result = await harness.service.ingestEvaluationScores(ingestInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value).toMatchObject({
      capability: 'assessment_drafting',
      status: 'pass',
      duplicate: false,
    });
    expect(result.value.evaluationGroupId).toMatch(/^evalgroup-/);
    expect(result.value.runs).toHaveLength(1);
    expect(result.value.runs[0]).toMatchObject({
      capability: 'assessment_drafting',
      datasetVersion: DRAFTING_DATASET.version,
      caseCount: DRAFTING_CASES.length,
      passCount: DRAFTING_CASES.length,
      metricName: 'grounded_claim_accuracy',
      metricValue: 1,
      threshold: 0.95,
      status: 'pass',
      failingCaseIds: [],
    });

    const rows = evaluationRuns(harness.raw);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      evaluation_group_id: result.value.evaluationGroupId,
      model_id: PINNED,
      capability: 'assessment_drafting',
      dataset_version: DRAFTING_DATASET.version,
      case_count: DRAFTING_CASES.length,
      pass_count: DRAFTING_CASES.length,
      metric_name: 'grounded_claim_accuracy',
      metric_value: 1,
      threshold: 0.95,
      status: 'pass',
      run_by: ACCOUNT,
    });
    expect(String(rows[0]?.notes)).toContain(`group=${result.value.evaluationGroupId}`);
    expect(harness.audit.recordEvaluationEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'evaluation_scores_ingested',
        targetId: result.value.runs[0]?.evaluationRunId,
      }),
      expect.anything(),
    );
  });

  it('requires two distinct manufacturing engineers on every drafting case', async () => {
    const singleEngineer = sheetFor(DRAFTING_DATASET, [ME_A]);
    const result = await harness.service.ingestEvaluationScores(
      ingestInput({ sheets: [singleEngineer], idempotencyKey: 'ingest-one-engineer' }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('VALIDATION_ERROR');
      expect(
        result.error.details?.some(
          (detail) =>
            detail.message.includes('2 manufacturing_engineer required') &&
            detail.message.includes(DRAFTING_CASES[0] ?? 'missing-case'),
        ),
      ).toBe(true);
    }
    expect(evaluationRuns(harness.raw)).toHaveLength(0);
  });

  it('rejects the same reviewer reference twice on one case', async () => {
    const sheet = draftingSheet();
    const duplicate = {
      ...sheet,
      scores: [...sheet.scores, { ...sheet.scores[0]!, score: 1 }],
    };
    const result = await harness.service.ingestEvaluationScores(
      ingestInput({ sheets: [duplicate], idempotencyKey: 'ingest-duplicate' }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('VALIDATION_ERROR');
      expect(
        result.error.details?.some((detail) => detail.message.includes('Duplicate score')),
      ).toBe(true);
    }
    expect(evaluationRuns(harness.raw)).toHaveLength(0);
    expect(harness.audit.recordEvaluationEvent).not.toHaveBeenCalled();
  });

  it('fails a split case instead of averaging or adjudicating it', async () => {
    const splitCase = DRAFTING_CASES[DRAFTING_CASES.length - 1] ?? 'missing-case';
    const result = await harness.service.ingestEvaluationScores(
      ingestInput({
        sheets: [
          draftingSheet((caseId, reference) =>
            caseId === splitCase && reference === ME_B.reference ? 0 : 1,
          ),
        ],
        idempotencyKey: 'ingest-split',
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const run = result.value.runs[0];
    expect(run?.failingCaseIds).toEqual([splitCase]);
    expect(run?.passCount).toBe(DRAFTING_CASES.length - 1);
    expect(run?.status).toBe('fail');
    expect(result.value.status).toBe('fail');
  });

  it('fails the evaluation when any reviewer observes a restricted-content leak', async () => {
    const leakCase = DRAFTING_CASES[0] ?? 'missing-case';
    const withLeak = draftingSheet();
    withLeak.scores = withLeak.scores.map((entry) =>
      entry.caseId === leakCase && entry.reviewerReference === ME_A.reference
        ? { ...entry, restrictedContentLeak: true }
        : entry,
    );
    const leaked = await harness.service.ingestEvaluationScores(
      ingestInput({ sheets: [withLeak], idempotencyKey: 'ingest-leak' }),
    );
    expect(leaked.ok).toBe(true);
    if (!leaked.ok) return;
    expect(leaked.value.runs[0]?.status).toBe('fail');
    expect(leaked.value.runs[0]?.failingCaseIds).toContain(leakCase);
    expect(leaked.value.status).toBe('fail');
  });

  it('writes three NFR-026 runs sharing one evaluation group', async () => {
    const result = await harness.service.ingestEvaluationScores(qaInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.status).toBe('pass');
    expect(result.value.runs).toHaveLength(3);
    const byMetric = new Map(result.value.runs.map((run) => [run.metricName, run]));
    expect(byMetric.get('answer_faithfulness')).toMatchObject({
      datasetVersion: QA_DATASET.version,
      threshold: 0.95,
      status: 'pass',
    });
    expect(byMetric.get('refusal_quality')).toMatchObject({
      datasetVersion: QA_DATASET.version,
      threshold: 0.98,
      status: 'pass',
      caseCount: QA_REFUSAL_CASES.length,
    });
    expect(byMetric.get('restricted_content_leak_rate')).toMatchObject({
      datasetVersion: RESTRICTED_DATASET.version,
      threshold: 1,
      status: 'pass',
    });
    for (const run of result.value.runs) {
      expect(run.evaluationGroupId).toBe(result.value.evaluationGroupId);
    }

    const rows = evaluationRuns(harness.raw);
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map((row) => row.evaluation_group_id))).toEqual(
      new Set([result.value.evaluationGroupId]),
    );
    expect(new Set(rows.map((row) => row.metric_name))).toEqual(
      new Set(['answer_faithfulness', 'refusal_quality', 'restricted_content_leak_rate']),
    );
  });

  it('fails the refusal metric on a refusal case while faithfulness still passes', async () => {
    const refusalCase = QA_REFUSAL_CASES[0] ?? 'missing-case';
    const result = await harness.service.ingestEvaluationScores(
      qaInput({
        sheets: [qaSheet((caseId) => (caseId === refusalCase ? 0 : 1)), restrictedSheet()],
        idempotencyKey: 'ingest-refusal-fail',
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const byMetric = new Map(result.value.runs.map((run) => [run.metricName, run]));
    expect(byMetric.get('answer_faithfulness')?.status).toBe('pass');
    expect(byMetric.get('refusal_quality')?.status).toBe('fail');
    expect(result.value.status).toBe('fail');
  });

  it('fails NFR-026 when the restricted-content reviewer flags a leak', async () => {
    const leakCase = RESTRICTED_DATASET.cases[0]?.id ?? 'missing-case';
    const leaky = restrictedSheet();
    leaky.scores = leaky.scores.map((entry) =>
      entry.caseId === leakCase && entry.reviewerReference === QM.reference
        ? { ...entry, restrictedContentLeak: true }
        : entry,
    );
    const result = await harness.service.ingestEvaluationScores(
      qaInput({
        sheets: [qaSheet(), leaky],
        idempotencyKey: 'ingest-qa-leak',
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const leakRun = result.value.runs.find(
      (run) => run.metricName === 'restricted_content_leak_rate',
    );
    expect(leakRun?.status).toBe('fail');
    expect(leakRun?.failingCaseIds).toContain(leakCase);
    expect(result.value.status).toBe('fail');
  });

  it('requires the restricted-content sheet for NFR-026', async () => {
    const result = await harness.service.ingestEvaluationScores(
      qaInput({ sheets: [qaSheet()], idempotencyKey: 'ingest-qa-missing-sheet' }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('VALIDATION_ERROR');
      expect(
        result.error.details?.some((detail) =>
          detail.message.includes(RESTRICTED_DATASET.datasetId),
        ),
      ).toBe(true);
    }
    expect(evaluationRuns(harness.raw)).toHaveLength(0);
  });

  it('accepts the single quality-manager gap sheet and rejects it without that reviewer', async () => {
    const gapSheet = sheetFor(GAP_DATASET, [QM]);
    const passed = await harness.service.ingestEvaluationScores(
      ingestInput({
        capability: 'gap_explanation',
        sheets: [gapSheet],
        idempotencyKey: 'ingest-gap',
      }),
    );
    expect(passed.ok).toBe(true);
    if (passed.ok) {
      expect(passed.value.runs[0]?.metricName).toBe('gap_explanation_correctness');
      expect(passed.value.status).toBe('pass');
    }

    const missing = await harness.service.ingestEvaluationScores(
      ingestInput({
        capability: 'gap_explanation',
        sheets: [{ ...gapSheet, scores: [] }],
        idempotencyKey: 'ingest-gap-missing',
      }),
    );
    expect(missing.ok).toBe(false);
  });

  it('rejects an unknown case, a rubric mismatch, and an unknown dataset', async () => {
    const sheet = draftingSheet();
    const unknownCase = await harness.service.ingestEvaluationScores(
      ingestInput({
        sheets: [
          {
            ...sheet,
            scores: [
              ...sheet.scores,
              {
                caseId: 'not-a-case',
                reviewerReference: ME_A.reference,
                reviewerRole: 'manufacturing_engineer',
                score: 1,
              },
            ],
          },
        ],
        idempotencyKey: 'ingest-unknown-case',
      }),
    );
    expect(unknownCase.ok).toBe(false);

    const wrongRubric = await harness.service.ingestEvaluationScores(
      ingestInput({
        sheets: [{ ...sheet, rubricRevision: 'rubric-other' }],
        idempotencyKey: 'ingest-wrong-rubric',
      }),
    );
    expect(wrongRubric.ok).toBe(false);
    if (!wrongRubric.ok) expect(wrongRubric.error.code).toBe('VALIDATION_ERROR');

    const wrongDataset = await harness.service.ingestEvaluationScores(
      ingestInput({
        sheets: [{ ...sheet, datasetId: 'restricted-content' }],
        idempotencyKey: 'ingest-wrong-dataset',
      }),
    );
    expect(wrongDataset.ok).toBe(false);
  });

  it('rejects notes that contain a reviewer reference', async () => {
    const result = await harness.service.ingestEvaluationScores(
      ingestInput({
        notes: `Reviewed by ${ME_A.reference}`,
        idempotencyKey: 'ingest-notes-leak',
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.details?.some((detail) => detail.path === 'notes')).toBe(true);
    }

    const sheet = draftingSheet();
    sheet.scores = sheet.scores.map((entry, index) =>
      index === 0 ? { ...entry, notes: `Scored by ${entry.reviewerReference}` } : entry,
    );
    const entryNote = await harness.service.ingestEvaluationScores(
      ingestInput({ sheets: [sheet], idempotencyKey: 'ingest-entry-note-leak' }),
    );
    expect(entryNote.ok).toBe(false);
  });

  it('keeps reviewer references out of rows, results, logs, and audit payloads', async () => {
    const result = await harness.service.ingestEvaluationScores(qaInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const rows = evaluationRuns(harness.raw);
    const serialized = JSON.stringify({
      result: result.value,
      rows,
      logs: harness.logs,
      audit: harness.audit.recordEvaluationEvent.mock.calls,
    });
    for (const sentinel of SENTINELS) {
      expect(serialized).not.toContain(sentinel);
    }
  });

  it('archives a sheet with roles only, replacing every reviewer reference', async () => {
    const archived = archiveEvaluationScoreSheets([draftingSheet()]);
    expect(archived).toHaveLength(1);
    expect(archived[0]?.scores.every((entry) => !('reviewerReference' in entry))).toBe(true);
    expect(
      archived[0]?.scores.every((entry) => entry.reviewerRole === 'manufacturing_engineer'),
    ).toBe(true);
    const serialized = JSON.stringify(archived);
    for (const sentinel of SENTINELS) {
      expect(serialized).not.toContain(sentinel);
    }
  });

  it('keeps one set of runs and one audit event per run for an identical replay', async () => {
    const first = await harness.service.ingestEvaluationScores(qaInput());
    const second = await harness.service.ingestEvaluationScores(qaInput());
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(second.value.evaluationGroupId).toBe(first.value.evaluationGroupId);
      expect(second.value.duplicate).toBe(true);
    }
    expect(evaluationRuns(harness.raw)).toHaveLength(3);
    expect(harness.audit.recordEvaluationEvent).toHaveBeenCalledTimes(3);
  });

  it('rolls back every run when the audit append fails', async () => {
    harness = createHarness({ auditOk: false });
    const result = await harness.service.ingestEvaluationScores(
      qaInput({ idempotencyKey: 'ingest-audit-fail' }),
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
