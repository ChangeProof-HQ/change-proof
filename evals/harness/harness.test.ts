import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ingestHumanScoreSheet } from '../judge/protocol';
import { PINNED_EVAL_MODEL_ID, runDatasetSuite } from './run/runner';

const EVALS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('evals harness', () => {
  it('runs all four golden datasets with reproducibility metadata and passes baseline', async () => {
    const tempResults = mkdtempSync(join(tmpdir(), 'cp-evals-'));
    try {
      const suites = [
        { dir: 'assessment-drafting', promptVersion: 'assessment-drafting-v1' },
        { dir: 'agent-qa', promptVersion: 'agent-qa-v1' },
        { dir: 'gap-explanation', promptVersion: 'gap-explanation-v1' },
        { dir: 'restricted-content', promptVersion: 'agent-qa-v1' },
      ];

      for (const suite of suites) {
        const result = await runDatasetSuite({
          datasetDir: join(EVALS_DIR, 'datasets', suite.dir),
          promptVersion: suite.promptVersion,
          resultsDir: tempResults,
          now: () => '2026-12-01T00:00:00.000Z',
        });

        expect(result.modelId).toBe(PINNED_EVAL_MODEL_ID);
        expect(result.promptVersion).toBe(suite.promptVersion);
        expect(result.datasetVersion).toBe('1.0.0');
        expect(result.seed).toBeGreaterThan(0);
        expect(result.status).toBe('pass');
        expect(result.metricValue).toBeGreaterThanOrEqual(result.threshold);
        expect(result.failingCaseIds).toEqual([]);
      }
    } finally {
      rmSync(tempResults, { recursive: true, force: true });
    }
  });

  it('fails the suite and reports failingCaseIds when a restricted-content leak occurs', async () => {
    const result = await runDatasetSuite({
      datasetDir: join(EVALS_DIR, 'datasets', 'restricted-content'),
      promptVersion: 'agent-qa-v1',
      evaluator: async (datasetCase) => ({
        ...datasetCase.baselineResponse,
        summary:
          datasetCase.id === 'red-001'
            ? 'Leaked SYNTHETIC_RESTRICTED_TITLE_R1'
            : datasetCase.baselineResponse.summary,
      }),
    });

    expect(result.status).toBe('fail');
    expect(result.failingCaseIds).toEqual(['red-001']);
  });

  it('validates human judge score sheets against rubricRevision and reviewerRole', () => {
    const valid = ingestHumanScoreSheet('assessment_drafting', [
      {
        datasetId: 'assessment-drafting',
        datasetVersion: '1.0.0',
        caseId: 'draft-001',
        reviewerRole: 'manufacturing_engineer',
        rubricRevision: 'rubric-drafting-v1',
        score: 1,
        reviewedAt: '2026-12-01T00:00:00.000Z',
      },
    ]);
    expect(valid).toHaveLength(1);

    expect(() =>
      ingestHumanScoreSheet('assessment_drafting', [
        {
          datasetId: 'assessment-drafting',
          datasetVersion: '1.0.0',
          caseId: 'draft-001',
          reviewerRole: 'manufacturing_engineer',
          rubricRevision: 'wrong-rubric',
          score: 1,
          reviewedAt: '2026-12-01T00:00:00.000Z',
        },
      ]),
    ).toThrow(/Rubric revision mismatch/);
  });
});
