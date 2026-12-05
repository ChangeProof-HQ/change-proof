import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { discoverDatasets } from './run/discovery.ts';
import { promptVersionForDataset } from './run/prompt-versions.ts';
import { HARNESS_REVISION, runDatasetSuite, type CandidateEvaluator } from './run/runner.ts';
import type { SuiteEvaluationResult } from './types';

/**
 * Evaluation CLI — `npm run eval`.
 *
 * Discovers every dataset under `evals/datasets/`, runs its suite through the harness runner,
 * writes a JSON artifact per suite, prints dataset/metric/value/threshold/status, and exits
 * non-zero when any suite misses its bar.
 *
 * The harness has no model runtime in Node, so the CLI runs in `fixture-baseline` mode: each case
 * is scored against its recorded `baselineResponse`. That exercises the scorer and the
 * reproducibility record, but it does NOT establish NFR-025, NFR-026, or NFR-027 conformance, so
 * the run is labelled as fixture-baseline in its output and in every artifact.
 * Specs: NFR-025, NFR-026, NFR-027, NFR-034, evals/AGENTS.md.
 */

const HARNESS_DIR = dirname(fileURLToPath(import.meta.url));
export const EVALS_DIR = resolve(HARNESS_DIR, '..');
export const DEFAULT_DATASETS_DIR = join(EVALS_DIR, 'datasets');
export const DEFAULT_RESULTS_DIR = join(EVALS_DIR, 'results');

const USAGE = `ChangeProof evaluation harness (fixture-baseline mode)

Usage: npm run eval [-- <options>]

Options:
  --dataset <id>      Run only the named dataset; repeatable.
  --results-dir <dir> Directory for JSON artifacts (default: evals/results).
  --help              Print this usage text.
`;

interface ParsedArgs {
  datasetIds: string[];
  resultsDir: string;
  help: boolean;
}

export interface EvaluationCliOptions {
  argv?: string[];
  datasetsRoot?: string;
  resultsDir?: string;
  /** Injected only by tests to simulate a suite failing its bar. */
  evaluator?: CandidateEvaluator;
  now?: () => string;
  log?: (line: string) => void;
}

export interface EvaluationCliOutcome {
  exitCode: number;
  results: SuiteEvaluationResult[];
}

function parseArgs(argv: string[], defaultResultsDir: string): ParsedArgs {
  const datasetIds: string[] = [];
  let resultsDir = defaultResultsDir;
  let help = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      help = true;
      continue;
    }
    if (arg === '--dataset') {
      const value = argv[index + 1];
      if (!value) {
        throw new Error('--dataset requires a dataset id.');
      }
      datasetIds.push(value);
      index += 1;
      continue;
    }
    if (arg === '--results-dir') {
      const value = argv[index + 1];
      if (!value) {
        throw new Error('--results-dir requires a directory path.');
      }
      resultsDir = resolve(value);
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument '${arg}'. Run with --help for usage.`);
  }

  return { datasetIds, resultsDir, help };
}

function formatValue(value: number): string {
  return value.toFixed(4);
}

function printTable(results: SuiteEvaluationResult[], log: (line: string) => void): void {
  const headers = ['dataset', 'metric', 'value', 'threshold', 'status'];
  const rows = results.map((result) => [
    result.datasetId,
    result.metricName,
    formatValue(result.metricValue),
    formatValue(result.threshold),
    result.status,
  ]);
  const widths = headers.map((header, column) =>
    Math.max(header.length, ...rows.map((row) => row[column].length)),
  );
  const renderRow = (cells: string[]) =>
    cells
      .map((cell, column) => cell.padEnd(widths[column]))
      .join('  ')
      .trimEnd();

  log(renderRow(headers));
  log(renderRow(widths.map((width) => '-'.repeat(width))));
  for (const row of rows) {
    log(renderRow(row));
  }
}

/**
 * Execute a sweep. Returns the process exit code instead of calling `process.exit`, so the CLI
 * stays testable in-process.
 */
export async function runEvaluationCli(
  options: EvaluationCliOptions = {},
): Promise<EvaluationCliOutcome> {
  const argv = options.argv ?? process.argv.slice(2);
  const datasetsRoot = options.datasetsRoot ?? DEFAULT_DATASETS_DIR;
  const resultsDir = options.resultsDir ?? DEFAULT_RESULTS_DIR;
  const log = options.log ?? ((line: string) => console.log(line));

  const parsed = parseArgs(argv, resultsDir);
  if (parsed.help) {
    log(USAGE);
    return { exitCode: 0, results: [] };
  }

  const discovered = discoverDatasets(datasetsRoot);
  const unknown = parsed.datasetIds.filter(
    (id) => !discovered.some((dataset) => dataset.datasetId === id),
  );
  if (unknown.length > 0) {
    throw new Error(
      `Unknown dataset id(s): ${unknown.join(', ')}. Known: ${discovered
        .map((dataset) => dataset.datasetId)
        .join(', ')}.`,
    );
  }

  const selected =
    parsed.datasetIds.length === 0
      ? discovered
      : discovered.filter((dataset) => parsed.datasetIds.includes(dataset.datasetId));
  if (selected.length === 0) {
    throw new Error(`No datasets found under '${datasetsRoot}'.`);
  }

  // One timestamp per sweep keeps the run's reproducibility record and artifact names coherent.
  const timestamp = (options.now ?? (() => new Date().toISOString()))();

  const results: SuiteEvaluationResult[] = [];
  for (const dataset of selected) {
    results.push(
      await runDatasetSuite({
        datasetDir: dataset.datasetDir,
        promptVersion: promptVersionForDataset(dataset.datasetId),
        evaluator: options.evaluator,
        resultsDir: parsed.resultsDir,
        now: () => timestamp,
      }),
    );
  }

  const failed = results.filter((result) => result.status !== 'pass');
  const mode = results[0]?.evaluationMode ?? 'fixture-baseline';
  const modelId = results[0]?.modelId ?? 'unknown';

  log('ChangeProof evaluation harness');
  log(`  Mode: ${mode}`);
  log(
    '  Responses replay each case fixture; no model runtime is invoked, so NFR-025, NFR-026, and ' +
      'NFR-027 conformance is NOT asserted by this run.',
  );
  log(`  Model id: ${modelId}`);
  log(`  Harness revision: ${HARNESS_REVISION}`);
  log(`  Timestamp: ${timestamp}`);
  log('');
  printTable(results, log);

  if (failed.length > 0) {
    log('');
    log('Failures:');
    for (const result of failed) {
      log(
        `  ${result.datasetId} (${result.nfrId}): ${
          result.failingCaseIds.join(', ') || 'no failing case ids recorded'
        }`,
      );
    }
  }

  log('');
  log(
    `Suites: ${results.length} run, ${results.length - failed.length} passed, ${failed.length} failed.`,
  );
  log(`Artifacts: ${parsed.resultsDir}`);

  return { exitCode: failed.length === 0 ? 0 : 1, results };
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (invokedDirectly) {
  try {
    const outcome = await runEvaluationCli();
    process.exitCode = outcome.exitCode;
  } catch (error) {
    console.error(`error: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
