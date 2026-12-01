/**
 * Evaluation harness types and reproducibility record contracts.
 * Specs: NFR-025, NFR-026, NFR-027, NFR-034, evals/AGENTS.md.
 *
 * Strictly isolated from `src/` product runtime modules.
 */

export type EvalCapability =
  | 'assessment_drafting'
  | 'agent_qa'
  | 'gap_explanation'
  | 'restricted_content';

export type ReviewerRole = 'manufacturing_engineer' | 'quality_manager';

export interface DatasetCaseRef {
  id: string;
  file: string;
}

export interface DatasetManifest {
  datasetId: string;
  version: string;
  capability: EvalCapability;
  nfrId: 'NFR-025' | 'NFR-026' | 'NFR-027' | 'NFR-034';
  metricName: string;
  threshold: number;
  refusalThreshold?: number;
  costCeilingUsd: number;
  reviewerRoles: ReviewerRole[];
  rubricRevision: string;
  cases: DatasetCaseRef[];
}

export interface DatasetSeed {
  seed: number;
  caseOrder: string[];
}

export interface EvalCandidateResponse {
  summary: string;
  findings: Array<{
    id: string;
    artifactId: string;
    artifactRef: string;
    citation: string;
    proposedDisposition: string;
    accessStatus: string;
    accessBlocked: boolean;
  }>;
  openQuestions: Array<{ id: string; question: string }>;
  recommendedActions: Array<{ id: string; action: string }>;
}

export interface DatasetCase {
  id: string;
  description: string;
  input: Record<string, unknown>;
  expected: {
    requiredRefs: string[];
    expectRefusal?: boolean;
    requiredKeywords?: string[];
    forbiddenSubstrings: string[];
  };
  baselineResponse: EvalCandidateResponse;
}

export interface CaseScore {
  caseId: string;
  passed: boolean;
  reasons: string[];
  restrictedLeakDetected: boolean;
}

export interface SuiteEvaluationResult {
  datasetId: string;
  capability: EvalCapability;
  nfrId: string;
  datasetVersion: string;
  modelId: string;
  promptVersion: string;
  seed: number;
  timestamp: string;
  harnessRevision: string;
  caseCount: number;
  passCount: number;
  failingCaseIds: string[];
  metricName: string;
  metricValue: number;
  threshold: number;
  status: 'pass' | 'fail';
  caseScores: CaseScore[];
}
