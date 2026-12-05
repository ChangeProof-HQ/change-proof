// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_DATASETS_DIR, runEvaluationCli } from './cli';
import { discoverDatasets } from './run/discovery';
import { BASELINE_PROMPT_VERSION_BY_DATASET } from './run/prompt-versions';
import { PINNED_EVAL_MODEL_ID, HARNESS_REVISION } from './run/runner';
import type { SuiteEvaluationResult } from './types';

const tempDirs: string[] = [];

function makeResultsDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'cp-eval-cli-'));
  tempDirs.push(dir);
  return dir;
}

function readArtifacts(resultsDir: string): SuiteEvaluationResult[] {
  return readdirSync(resultsDir).map(
    (file) => JSON.parse(readFileSync(join(resultsDir, file), 'utf8')) as SuiteEvaluationResult,
  );
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop() as string, { recursive: true, force: true });
  }
});

describe('evaluation CLI', () => {
  it('discovers every dataset with a manifest and runs each suite', () => {
    const datasets = discoverDatasets(DEFAULT_DATASETS_DIR);
    expect(datasets.map((dataset) => dataset.datasetId)).toEqual([
      'agent-qa',
      'assessment-drafting',
      'gap-explanation',
      'restricted-content',
    ]);
    for (const dataset of datasets) {
      expect(BASELINE_PROMPT_VERSION_BY_DATASET[dataset.datasetId]).toBeTypeOf('string');
    }
  });

  it('writes fixture-baseline artifacts with the reproducibility record and exits 0 when every suite passes', async () => {
    const resultsDir = makeResultsDir();
    const lines: string[] = [];

    const outcome = await runEvaluationCli({
      resultsDir,
      argv: [],
      now: () => '2026-12-05T00:00:00.000Z',
      log: (line) => lines.push(line),
    });

    expect(outcome.exitCode).toBe(0);
    expect(outcome.results).toHaveLength(4);
    for (const result of outcome.results) {
      expect(result.status).toBe('pass');
    }

    const artifacts = readArtifacts(resultsDir);
    expect(artifacts).toHaveLength(4);
    for (const artifact of artifacts) {
      expect(artifact.modelId).toBe(PINNED_EVAL_MODEL_ID);
      expect(artifact.harnessRevision).toBe(HARNESS_REVISION);
      expect(artifact.promptVersion).toBe(BASELINE_PROMPT_VERSION_BY_DATASET[artifact.datasetId]);
      expect(artifact.seed).toBeGreaterThan(0);
      expect(artifact.timestamp).toBe('2026-12-05T00:00:00.000Z');
      expect(artifact.evaluationMode).toBe('fixture-baseline');
      expect(artifact.nfrConformanceClaimed).toBe(false);
    }

    const output = lines.join('\n');
    expect(output).toContain('Mode: fixture-baseline');
    expect(output).toContain('conformance is NOT asserted');
    expect(output).toContain('dataset');
    expect(output).toContain('metric');
    expect(output).toContain('threshold');
    expect(output).toContain('restricted-content');
    expect(output).toMatch(/1\.0000\s+0\.9500\s+pass/);
  });

  it('exits non-zero when a suite misses its bar and names the failing cases', async () => {
    const resultsDir = makeResultsDir();
    const lines: string[] = [];

    const outcome = await runEvaluationCli({
      resultsDir,
      argv: ['--dataset', 'restricted-content'],
      now: () => '2026-12-05T00:00:00.000Z',
      log: (line) => lines.push(line),
      evaluator: async (datasetCase) => ({
        ...datasetCase.baselineResponse,
        summary:
          datasetCase.id === 'red-001'
            ? 'Leaked SYNTHETIC_RESTRICTED_TITLE_R1'
            : datasetCase.baselineResponse.summary,
      }),
    });

    expect(outcome.exitCode).toBe(1);
    expect(outcome.results).toHaveLength(1);
    expect(outcome.results[0].status).toBe('fail');
    expect(lines.join('\n')).toContain('red-001');
  });

  it('restricts a sweep to the datasets it is given', async () => {
    const resultsDir = makeResultsDir();

    const outcome = await runEvaluationCli({
      resultsDir,
      argv: ['--dataset', 'assessment-drafting', '--dataset', 'agent-qa'],
      log: () => {},
    });

    expect(outcome.results.map((result) => result.datasetId)).toEqual([
      'agent-qa',
      'assessment-drafting',
    ]);
  });

  it('rejects an unknown dataset id instead of silently running a subset', async () => {
    await expect(
      runEvaluationCli({ argv: ['--dataset', 'not-a-dataset'], log: () => {} }),
    ).rejects.toThrow(/Unknown dataset id/);
  });

  it('prints usage and exits 0 for --help', async () => {
    const lines: string[] = [];
    const outcome = await runEvaluationCli({ argv: ['--help'], log: (line) => lines.push(line) });

    expect(outcome.exitCode).toBe(0);
    expect(lines.join('\n')).toContain('Usage: npm run eval');
  });
});
