import type {
  EvaluationCapability,
  EvaluationCaseFixture,
  EvaluationDataset,
  EvaluationDatasetCapability,
  EvaluationReviewerRole,
} from './dataset-contracts';
import type {
  EvaluationMetricRunResult,
  EvaluationRunStatus,
  EvaluationScoreSheet,
  HumanScoreEntry,
} from './score-sheet';
import type { Result, ServiceErrorDetail } from '../types';

/**
 * Pure score-sheet validation and unanimity aggregation.
 * Specs: nfr.md NFR-025, NFR-026, NFR-027 (reviewer coverage, consensus, split
 *        verdicts, restricted-content override), architecture.md (Analytics and
 *        Evaluation Service), evals/AGENTS.md.
 *
 * A case passes only when every reviewer who scored it meets the case pass mark.
 * Scores are never averaged, weighted, or discarded, a split case fails, and no
 * reviewer, administrator, or harness adjudicates it into a pass.
 */

/** The rubric's case pass mark: every applicable dimension must score a full 1. */
export const CASE_PASS_MARK = 1;

export interface ReviewerRequirement {
  role: EvaluationReviewerRole;
  count: number;
}

/**
 * Reviewer coverage per dataset capability, copied from the roles and counts
 * NFR-025..NFR-027 name. The dataset manifest binds the roles; the count is
 * specified here so a single-role manifest cannot silently weaken a two-engineer
 * capability.
 */
export const REVIEWER_COVERAGE: Record<
  EvaluationDatasetCapability,
  readonly ReviewerRequirement[]
> = {
  assessment_drafting: [{ role: 'manufacturing_engineer', count: 2 }],
  agent_qa: [
    { role: 'quality_manager', count: 1 },
    { role: 'manufacturing_engineer', count: 1 },
  ],
  gap_explanation: [{ role: 'quality_manager', count: 1 }],
  restricted_content: [
    { role: 'quality_manager', count: 1 },
    { role: 'manufacturing_engineer', count: 1 },
  ],
};

export type CaseScope = 'all' | 'sufficient_evidence' | 'insufficient_evidence';

export interface CapabilityMetricSpec {
  metricName: string;
  datasetCapability: EvaluationDatasetCapability;
  caseScope: CaseScope;
  /** Which dataset bar the run compares against. */
  thresholdFrom: 'metric' | 'refusal';
}

/**
 * One entry per EvaluationRun a capability evaluation must produce. NFR-025 and
 * NFR-027 produce one; NFR-026 produces faithfulness, refusal, and leak runs.
 */
export const CAPABILITY_METRICS: Record<EvaluationCapability, readonly CapabilityMetricSpec[]> = {
  assessment_drafting: [
    {
      metricName: 'grounded_claim_accuracy',
      datasetCapability: 'assessment_drafting',
      caseScope: 'all',
      thresholdFrom: 'metric',
    },
  ],
  agent_qa: [
    {
      metricName: 'answer_faithfulness',
      datasetCapability: 'agent_qa',
      caseScope: 'sufficient_evidence',
      thresholdFrom: 'metric',
    },
    {
      metricName: 'refusal_quality',
      datasetCapability: 'agent_qa',
      caseScope: 'insufficient_evidence',
      thresholdFrom: 'refusal',
    },
    {
      metricName: 'restricted_content_leak_rate',
      datasetCapability: 'restricted_content',
      caseScope: 'all',
      thresholdFrom: 'metric',
    },
  ],
  gap_explanation: [
    {
      metricName: 'gap_explanation_correctness',
      datasetCapability: 'gap_explanation',
      caseScope: 'all',
      thresholdFrom: 'metric',
    },
  ],
};

export function requiredDatasetCapabilities(
  capability: EvaluationCapability,
): EvaluationDatasetCapability[] {
  return [...new Set(CAPABILITY_METRICS[capability].map((spec) => spec.datasetCapability))];
}

export interface ValidatedScoreSheets {
  datasets: Map<EvaluationDatasetCapability, EvaluationDataset>;
  sheets: Map<EvaluationDatasetCapability, EvaluationScoreSheet>;
}

function validationFailure(details: ServiceErrorDetail[]): Result<never> {
  return {
    ok: false,
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Human score sheet failed validation.',
      details,
    },
  };
}

function caseIdsFor(dataset: EvaluationDataset): Set<string> {
  return new Set(dataset.cases.map((datasetCase) => datasetCase.id));
}

function requiredRoleSet(capability: EvaluationDatasetCapability): Set<EvaluationReviewerRole> {
  return new Set(REVIEWER_COVERAGE[capability].map((requirement) => requirement.role));
}

/** True when `value` appears in `text` as a whole token, not inside another word. */
function containsToken(text: string, value: string): boolean {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`).test(text);
}

/**
 * Validates one capability's sheets against the datasets its metrics draw on.
 * Rejects an unknown case or dataset, a version or rubric mismatch, a duplicate
 * reviewer reference on a case, and any case that lacks a required reviewer.
 * The reviewer reference is never interpolated into an error.
 */
export function validateScoreSheets(params: {
  capability: EvaluationCapability;
  sheets: readonly EvaluationScoreSheet[];
  findDataset: (capability: EvaluationDatasetCapability) => EvaluationDataset | undefined;
  notes?: string;
}): Result<ValidatedScoreSheets> {
  const { capability, sheets, findDataset } = params;
  const details: ServiceErrorDetail[] = [];
  const expectedCapabilities = requiredDatasetCapabilities(capability);
  const datasets = new Map<EvaluationDatasetCapability, EvaluationDataset>();
  const byCapability = new Map<EvaluationDatasetCapability, EvaluationScoreSheet>();

  for (const datasetCapability of expectedCapabilities) {
    const dataset = findDataset(datasetCapability);
    if (!dataset) {
      details.push({
        path: 'sheets',
        message: `No dataset is declared for '${datasetCapability}'.`,
      });
      continue;
    }
    datasets.set(datasetCapability, dataset);
  }

  if (sheets.length !== expectedCapabilities.length) {
    details.push({
      path: 'sheets',
      message: `Capability '${capability}' requires ${expectedCapabilities.length} score sheet(s), received ${sheets.length}.`,
    });
  }

  sheets.forEach((sheet, index) => {
    const path = `sheets[${index}]`;
    const match = expectedCapabilities.find(
      (datasetCapability) => datasets.get(datasetCapability)?.datasetId === sheet.datasetId,
    );
    if (!match) {
      details.push({
        path: `${path}.datasetId`,
        message: `Dataset '${sheet.datasetId}' is not used by capability '${capability}'.`,
      });
      return;
    }
    if (byCapability.has(match)) {
      details.push({
        path: `${path}.datasetId`,
        message: `Dataset '${sheet.datasetId}' has more than one score sheet.`,
      });
      return;
    }
    byCapability.set(match, sheet);
  });

  for (const spec of CAPABILITY_METRICS[capability]) {
    const dataset = datasets.get(spec.datasetCapability);
    if (dataset && selectCases(dataset, spec.caseScope).length === 0) {
      details.push({
        path: 'sheets',
        message: `Metric '${spec.metricName}' has no cases in dataset '${dataset.datasetId}'.`,
      });
    }
  }

  for (const datasetCapability of expectedCapabilities) {
    const dataset = datasets.get(datasetCapability);
    const sheet = byCapability.get(datasetCapability);
    if (!dataset) continue;
    if (!sheet) {
      details.push({
        path: 'sheets',
        message: `Missing score sheet for dataset '${dataset.datasetId}'.`,
      });
      continue;
    }

    const path = `sheets[${dataset.datasetId}]`;
    if (sheet.datasetVersion !== dataset.version) {
      details.push({
        path: `${path}.datasetVersion`,
        message: `Score sheet version '${sheet.datasetVersion}' does not match dataset '${dataset.version}'.`,
      });
    }
    if (sheet.rubricRevision !== dataset.rubricRevision) {
      details.push({
        path: `${path}.rubricRevision`,
        message: `Rubric revision '${sheet.rubricRevision}' does not match the dataset's '${dataset.rubricRevision}'.`,
      });
    }

    const knownCases = caseIdsFor(dataset);
    const allowedRoles = requiredRoleSet(datasetCapability);
    const seen = new Set<string>();
    const entriesByCase = new Map<string, HumanScoreEntry[]>();

    sheet.scores.forEach((entry, index) => {
      const entryPath = `${path}.scores[${index}]`;
      if (!knownCases.has(entry.caseId)) {
        details.push({
          path: `${entryPath}.caseId`,
          message: `Unknown case '${entry.caseId}' for dataset '${dataset.datasetId}'.`,
        });
        return;
      }
      if (!allowedRoles.has(entry.reviewerRole)) {
        details.push({
          path: `${entryPath}.reviewerRole`,
          message: `Reviewer role '${entry.reviewerRole}' is not required for dataset '${dataset.datasetId}'.`,
        });
      }
      const key = `${entry.caseId}|${entry.reviewerReference}`;
      if (seen.has(key)) {
        details.push({
          path: entryPath,
          message: `Duplicate score for case '${entry.caseId}' by the same reviewer reference.`,
        });
      }
      seen.add(key);
      const bucket = entriesByCase.get(entry.caseId) ?? [];
      bucket.push(entry);
      entriesByCase.set(entry.caseId, bucket);
    });

    for (const datasetCase of dataset.cases) {
      const entries = entriesByCase.get(datasetCase.id) ?? [];
      if (entries.length === 0) {
        details.push({
          path: 'sheets',
          message: `Missing score for case '${datasetCase.id}'.`,
        });
        continue;
      }
      for (const requirement of REVIEWER_COVERAGE[datasetCapability]) {
        const references = new Set(
          entries
            .filter((entry) => entry.reviewerRole === requirement.role)
            .map((entry) => entry.reviewerReference),
        );
        if (references.size < requirement.count) {
          details.push({
            path: 'sheets',
            message: `Missing reviewer for case '${datasetCase.id}': ${requirement.count} ${requirement.role} required.`,
          });
        }
      }
    }
  }

  const references = new Set(
    sheets.flatMap((sheet) => sheet.scores.map((score) => score.reviewerReference)),
  );
  if (
    params.notes &&
    [...references].some((reference) => containsToken(params.notes ?? '', reference))
  ) {
    details.push({
      path: 'notes',
      message: 'Evaluation notes must not contain a reviewer reference.',
    });
  }
  for (const sheet of sheets) {
    for (const entry of sheet.scores) {
      if (
        entry.notes &&
        [...references].some((reference) => containsToken(entry.notes ?? '', reference))
      ) {
        details.push({
          path: `sheets[${sheet.datasetId}].scores[${entry.caseId}].notes`,
          message: 'Score notes must not contain a reviewer reference.',
        });
      }
    }
  }

  if (details.length > 0) {
    return validationFailure(details);
  }

  return { ok: true, value: { datasets, sheets: byCapability } };
}

function selectCases(dataset: EvaluationDataset, scope: CaseScope): EvaluationCaseFixture[] {
  switch (scope) {
    case 'sufficient_evidence':
      return dataset.cases.filter((datasetCase) => datasetCase.expected.expectRefusal !== true);
    case 'insufficient_evidence':
      return dataset.cases.filter((datasetCase) => datasetCase.expected.expectRefusal === true);
    case 'all':
    default:
      return [...dataset.cases];
  }
}

interface CaseVerdict {
  passed: boolean;
  leak: boolean;
}

/**
 * Consensus verdict for one case: every reviewer must reach the pass mark and no
 * reviewer may have observed a restricted-content leak. A split is a failure.
 */
export function caseVerdict(entries: readonly HumanScoreEntry[]): CaseVerdict {
  const leak = entries.some((entry) => entry.restrictedContentLeak === true);
  const passed =
    !leak && entries.length > 0 && entries.every((entry) => entry.score >= CASE_PASS_MARK);
  return { passed, leak };
}

function thresholdFor(spec: CapabilityMetricSpec, dataset: EvaluationDataset): number {
  return spec.thresholdFrom === 'refusal'
    ? (dataset.refusalThreshold ?? dataset.threshold)
    : dataset.threshold;
}

/**
 * Computes one run per capability metric. The metric is the share of cases whose
 * reviewers all pass; a case with a leak fails and forces its run to fail even
 * when the arithmetic would clear the bar.
 */
export function computeEvaluationRuns(params: {
  capability: EvaluationCapability;
  evaluationGroupId: string;
  validated: ValidatedScoreSheets;
  runIdFor: (metricName: string, datasetVersion: string) => string;
}): EvaluationMetricRunResult[] {
  const { capability, evaluationGroupId, validated, runIdFor } = params;

  return CAPABILITY_METRICS[capability].map((spec) => {
    const dataset = validated.datasets.get(spec.datasetCapability);
    const sheet = validated.sheets.get(spec.datasetCapability);
    if (!dataset || !sheet) {
      // Validation rejects a missing dataset or sheet before computation.
      throw new Error(`Missing validated score sheet for '${spec.datasetCapability}'.`);
    }

    const entriesByCase = new Map<string, HumanScoreEntry[]>();
    for (const entry of sheet.scores) {
      const bucket = entriesByCase.get(entry.caseId) ?? [];
      bucket.push(entry);
      entriesByCase.set(entry.caseId, bucket);
    }

    const cases = selectCases(dataset, spec.caseScope);
    const failingCaseIds: string[] = [];
    let leaked = false;
    let passCount = 0;

    for (const datasetCase of cases) {
      const verdict = caseVerdict(entriesByCase.get(datasetCase.id) ?? []);
      leaked = leaked || verdict.leak;
      if (verdict.passed) {
        passCount += 1;
      } else {
        failingCaseIds.push(datasetCase.id);
      }
    }

    const caseCount = cases.length;
    const metricValue = caseCount === 0 ? 0 : Number((passCount / caseCount).toFixed(4));
    const threshold = thresholdFor(spec, dataset);
    const status: EvaluationRunStatus =
      caseCount > 0 && metricValue >= threshold && !leaked ? 'pass' : 'fail';

    return {
      evaluationRunId: runIdFor(spec.metricName, dataset.version),
      evaluationGroupId,
      capability,
      datasetVersion: dataset.version,
      metricName: spec.metricName,
      caseCount,
      passCount,
      metricValue,
      threshold,
      status,
      failingCaseIds,
    };
  });
}

/**
 * A capability evaluation passes only when its group holds a run for every metric
 * the capability declares and every one of those runs passes. A missing metric is
 * a failure, never an omission.
 */
export function evaluateEvaluationGroup(
  capability: EvaluationCapability,
  runs: readonly Pick<EvaluationMetricRunResult, 'metricName' | 'status'>[],
): EvaluationRunStatus {
  return CAPABILITY_METRICS[capability].every((spec) =>
    runs.some((run) => run.metricName === spec.metricName && run.status === 'pass'),
  )
    ? 'pass'
    : 'fail';
}
