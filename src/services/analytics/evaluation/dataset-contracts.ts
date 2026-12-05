/**
 * Evaluation dataset contracts shared by the generated Forge module and the
 * Analytics and Evaluation Service.
 *
 * Canonical data lives under `evals/datasets/`; the generated module is derived
 * output (ADR-004). These types contain data only and no runner or scoring logic.
 * Specs: NFR-025, NFR-026, NFR-027, NFR-034, evals/AGENTS.md.
 */

export type EvaluationCapability = 'assessment_drafting' | 'agent_qa' | 'gap_explanation';

/** A dataset capability may include `restricted_content`, which has no EvaluationRun row. */
export type EvaluationDatasetCapability = EvaluationCapability | 'restricted_content';

export type EvaluationReviewerRole = 'manufacturing_engineer' | 'quality_manager';

export interface EvaluationCaseExpectation {
  requiredRefs: string[];
  expectRefusal?: boolean;
  requiredKeywords?: string[];
  forbiddenSubstrings: string[];
}

export interface EvaluationCaseFixture {
  id: string;
  description: string;
  input: Record<string, unknown>;
  expected: EvaluationCaseExpectation;
}

export interface EvaluationDataset {
  datasetId: string;
  version: string;
  capability: EvaluationDatasetCapability;
  nfrId: string;
  metricName: string;
  threshold: number;
  refusalThreshold?: number;
  costCeilingUsd: number;
  reviewerRoles: EvaluationReviewerRole[];
  rubricRevision: string;
  seed: number;
  caseOrder: string[];
  cases: EvaluationCaseFixture[];
}

/** The three capabilities `schema.md` declares for EvaluationRun. */
export const SERVICE_EVALUATION_CAPABILITIES: readonly EvaluationCapability[] = [
  'assessment_drafting',
  'agent_qa',
  'gap_explanation',
];

export function isServiceEvaluationCapability(
  capability: string,
): capability is EvaluationCapability {
  return (SERVICE_EVALUATION_CAPABILITIES as readonly string[]).includes(capability);
}
