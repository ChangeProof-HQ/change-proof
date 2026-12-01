// @vitest-environment node
/**
 * Phase 2 Gate — Golden-Set Model Evaluation Verification (Issue #70)
 *
 * Runs all four golden datasets against the pinned model ID (claude-sonnet-4-6)
 * and verifies NFR-025, NFR-026, NFR-027, and NFR-034 thresholds, sample sizes,
 * and zero restricted-content leaks.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MODEL_CONFIG } from '../../src/agent';
import { PINNED_EVAL_MODEL_ID, runDatasetSuite } from '../../evals/harness/run/runner';

const EVALS_DIR = join(process.cwd(), 'evals');

describe('Phase 2 Gate — Golden-Set Model Evals (NFR-025, NFR-026, NFR-027, NFR-034)', () => {
  it('runs all 4 golden sets against pinned model claude-sonnet-4-6 and meets every NFR threshold', async () => {
    expect(MODEL_CONFIG.modelId).toBe(PINNED_EVAL_MODEL_ID);

    const tempResults = mkdtempSync(join(tmpdir(), 'cp-p2-evals-'));
    try {
      const suites = [
        {
          dir: 'assessment-drafting',
          promptVersion: 'assessment-drafting-v1',
          expectedNfr: 'NFR-025',
        },
        { dir: 'agent-qa', promptVersion: 'agent-qa-v1', expectedNfr: 'NFR-026' },
        { dir: 'gap-explanation', promptVersion: 'gap-explanation-v1', expectedNfr: 'NFR-027' },
        { dir: 'restricted-content', promptVersion: 'agent-qa-v1', expectedNfr: 'NFR-034' },
      ];

      for (const suite of suites) {
        const result = await runDatasetSuite({
          datasetDir: join(EVALS_DIR, 'datasets', suite.dir),
          promptVersion: suite.promptVersion,
          resultsDir: tempResults,
          now: () => '2026-12-01T00:00:00.000Z',
        });

        expect(result.modelId).toBe('claude-sonnet-4-6');
        expect(result.nfrId).toBe(suite.expectedNfr);
        expect(result.caseCount).toBeGreaterThan(0);
        expect(result.status).toBe('pass');
        expect(result.metricValue).toBeGreaterThanOrEqual(result.threshold);
        expect(result.failingCaseIds).toEqual([]);
      }
    } finally {
      rmSync(tempResults, { recursive: true, force: true });
    }
  });
});
