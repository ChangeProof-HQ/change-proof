import { EVALUATION_DATASETS } from './datasets.generated';
import type {
  EvaluationCapability,
  EvaluationCaseFixture,
  EvaluationDataset,
} from './dataset-contracts';

/**
 * Read-only access to the generated evaluation datasets. The canonical source is
 * `evals/datasets/`; the parity test fails when the generated module diverges
 * (ADR-004).
 * Specs: NFR-025, NFR-026, NFR-027, NFR-034.
 */

export const EVALUATION_DATASETS_BY_CAPABILITY: ReadonlyMap<
  EvaluationCapability,
  EvaluationDataset
> = new Map(
  EVALUATION_DATASETS.filter((dataset) =>
    ['assessment_drafting', 'agent_qa', 'gap_explanation'].includes(dataset.capability),
  ).map((dataset) => [dataset.capability as EvaluationCapability, dataset]),
);

export const ALL_EVALUATION_DATASETS: readonly EvaluationDataset[] = EVALUATION_DATASETS;

export function findEvaluationDataset(
  capability: EvaluationCapability,
  version?: string,
): EvaluationDataset | undefined {
  const dataset = EVALUATION_DATASETS_BY_CAPABILITY.get(capability);
  if (!dataset) return undefined;
  if (version !== undefined && dataset.version !== version) return undefined;
  return dataset;
}

export function findEvaluationCase(
  dataset: EvaluationDataset,
  caseId: string,
): EvaluationCaseFixture | undefined {
  return dataset.cases.find((entry) => entry.id === caseId);
}
