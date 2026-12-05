import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// Value imports carry the `.ts` extension so `node evals/harness/cli.ts` resolves them with
// Node's native type stripping; type-only imports are erased and need no extension.
import { writeSuiteReport } from '../reporting/reporter.ts';
import { scoreCase, scoreSuite } from '../scoring/scorer.ts';
import type {
  DatasetCase,
  DatasetManifest,
  DatasetSeed,
  EvalCandidateResponse,
  EvaluationMode,
  SuiteEvaluationResult,
} from '../types';

/**
 * Evaluation suite runner.
 * Loads dataset manifest, seed, and cases; invokes the candidate evaluator;
 * scores against NFR thresholds; and records reproducibility metadata.
 */

export const HARNESS_REVISION = '1.0.0' as const;
export const PINNED_EVAL_MODEL_ID = 'claude-sonnet-4-6' as const;

export type CandidateEvaluator = (
  datasetCase: DatasetCase,
  context: { modelId: string; promptVersion: string; seed: number },
) => Promise<EvalCandidateResponse>;

export const baselineFixtureEvaluator: CandidateEvaluator = async (datasetCase) => {
  return datasetCase.baselineResponse;
};

export function loadDatasetSuite(datasetDir: string): {
  manifest: DatasetManifest;
  seed: DatasetSeed;
  cases: DatasetCase[];
} {
  const manifest = JSON.parse(
    readFileSync(join(datasetDir, 'manifest.json'), 'utf8'),
  ) as DatasetManifest;
  const seed = JSON.parse(readFileSync(join(datasetDir, 'seed.json'), 'utf8')) as DatasetSeed;

  const casesById = new Map<string, DatasetCase>();
  for (const ref of manifest.cases) {
    const loaded = JSON.parse(readFileSync(join(datasetDir, ref.file), 'utf8')) as DatasetCase;
    if (loaded.id !== ref.id) {
      throw new Error(`Case id mismatch: manifest '${ref.id}' vs file '${loaded.id}'`);
    }
    casesById.set(ref.id, loaded);
  }

  const orderedCases: DatasetCase[] = seed.caseOrder.map((id) => {
    const found = casesById.get(id);
    if (!found) {
      throw new Error(`Seed case '${id}' is missing from manifest case index.`);
    }
    return found;
  });

  return { manifest, seed, cases: orderedCases };
}

export async function runDatasetSuite(params: {
  datasetDir: string;
  promptVersion: string;
  modelId?: string;
  evaluator?: CandidateEvaluator;
  resultsDir?: string;
  evaluationMode?: EvaluationMode;
  now?: () => string;
}): Promise<SuiteEvaluationResult> {
  const { manifest, seed, cases } = loadDatasetSuite(params.datasetDir);
  const modelId = params.modelId ?? PINNED_EVAL_MODEL_ID;
  const evaluator = params.evaluator ?? baselineFixtureEvaluator;
  const evaluationMode: EvaluationMode = params.evaluationMode ?? 'fixture-baseline';
  const timestamp = (params.now ?? (() => new Date().toISOString()))();

  const caseScores = [];
  for (const datasetCase of cases) {
    const response = await evaluator(datasetCase, {
      modelId,
      promptVersion: params.promptVersion,
      seed: seed.seed,
    });
    caseScores.push(scoreCase(datasetCase, response));
  }

  const summary = scoreSuite(manifest, caseScores);

  const result: SuiteEvaluationResult = {
    datasetId: manifest.datasetId,
    capability: manifest.capability,
    nfrId: manifest.nfrId,
    datasetVersion: manifest.version,
    modelId,
    promptVersion: params.promptVersion,
    seed: seed.seed,
    timestamp,
    harnessRevision: HARNESS_REVISION,
    evaluationMode,
    nfrConformanceClaimed: evaluationMode === 'model-backed',
    caseCount: summary.caseCount,
    passCount: summary.passCount,
    failingCaseIds: summary.failingCaseIds,
    metricName: manifest.metricName,
    metricValue: summary.metricValue,
    threshold: manifest.threshold,
    status: summary.status,
    caseScores,
  };

  if (params.resultsDir) {
    writeSuiteReport(params.resultsDir, result);
  }

  return result;
}
