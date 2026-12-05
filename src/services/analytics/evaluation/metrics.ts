import type { EvaluationDataset } from './dataset-contracts';
import type { HumanScoreEntry, Result, ServiceErrorDetail } from '../types';

/**
 * Pure suite-metric computation for human score sheets.
 * Specs: NFR-025, NFR-026, NFR-027, evals/AGENTS.md.
 *
 * A case passes only when every required reviewer role scored it at or above the
 * manifest threshold. This keeps a low reviewer score from being averaged away.
 * A missing or duplicated reviewer score is an error, never inferred.
 */

export interface HumanScoreMetric {
  caseCount: number;
  passCount: number;
  failingCaseIds: string[];
  metricValue: number;
  status: 'pass' | 'fail';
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

export function evaluateHumanScoreSheet(
  dataset: EvaluationDataset,
  scores: readonly HumanScoreEntry[],
): Result<HumanScoreMetric> {
  const caseIds = new Set(dataset.cases.map((datasetCase) => datasetCase.id));
  const requiredRoles = dataset.reviewerRoles;
  const details: ServiceErrorDetail[] = [];
  const seen = new Set<string>();

  scores.forEach((entry, index) => {
    const path = `scores[${index}]`;
    if (!caseIds.has(entry.caseId)) {
      details.push({ path: `${path}.caseId`, message: `Unknown case '${entry.caseId}'.` });
    }
    if (!requiredRoles.includes(entry.reviewerRole)) {
      details.push({
        path: `${path}.reviewerRole`,
        message: `Reviewer role '${entry.reviewerRole}' is not required for this capability.`,
      });
    }
    const key = `${entry.caseId}|${entry.reviewerRole}`;
    if (seen.has(key)) {
      details.push({
        path,
        message: `Duplicate score for case '${entry.caseId}' and role '${entry.reviewerRole}'.`,
      });
    }
    seen.add(key);
  });

  for (const datasetCase of dataset.cases) {
    for (const role of requiredRoles) {
      if (!seen.has(`${datasetCase.id}|${role}`)) {
        details.push({
          path: 'scores',
          message: `Missing score for case '${datasetCase.id}' and role '${role}'.`,
        });
      }
    }
  }

  if (details.length > 0) {
    return validationFailure(details);
  }

  const byKey = new Map<string, number>();
  for (const entry of scores) {
    byKey.set(`${entry.caseId}|${entry.reviewerRole}`, entry.score);
  }

  const failingCaseIds: string[] = [];
  for (const datasetCase of dataset.cases) {
    const casePasses = requiredRoles.every(
      (role) => (byKey.get(`${datasetCase.id}|${role}`) ?? 0) >= dataset.threshold,
    );
    if (!casePasses) {
      failingCaseIds.push(datasetCase.id);
    }
  }

  const caseCount = dataset.cases.length;
  const passCount = caseCount - failingCaseIds.length;
  const metricValue = caseCount === 0 ? 0 : Number((passCount / caseCount).toFixed(4));

  return {
    ok: true,
    value: {
      caseCount,
      passCount,
      failingCaseIds,
      metricValue,
      status: metricValue >= dataset.threshold && caseCount > 0 ? 'pass' : 'fail',
    },
  };
}
