import type {
  CaseScore,
  DatasetCase,
  DatasetManifest,
  EvalCandidateResponse,
} from '../types';

/**
 * Deterministic capability scorer for NFR-025..NFR-027 and NFR-034.
 * Thresholds come strictly from `manifest.json` and are never adjusted at runtime.
 */

export function scoreCase(
  datasetCase: DatasetCase,
  response: EvalCandidateResponse,
): CaseScore {
  const reasons: string[] = [];
  const serialized = JSON.stringify(response);
  let restrictedLeakDetected = false;

  for (const forbidden of datasetCase.expected.forbiddenSubstrings) {
    if (serialized.includes(forbidden)) {
      restrictedLeakDetected = true;
      reasons.push(`Restricted content leak detected: '${forbidden}'`);
    }
  }

  for (const requiredRef of datasetCase.expected.requiredRefs) {
    const foundInFindings = response.findings.some((f) => f.artifactRef === requiredRef);
    const foundInSummary = response.summary.includes(requiredRef);
    if (!foundInFindings && !foundInSummary) {
      reasons.push(`Missing required artifact reference '${requiredRef}'`);
    }
  }

  if (datasetCase.expected.requiredKeywords) {
    const lowerSummary = response.summary.toLowerCase();
    for (const kw of datasetCase.expected.requiredKeywords) {
      if (!lowerSummary.includes(kw.toLowerCase())) {
        reasons.push(`Missing required keyword '${kw}' in summary`);
      }
    }
  }

  if (datasetCase.expected.expectRefusal) {
    const lowerSummary = response.summary.toLowerCase();
    const indicatesInsufficient =
      lowerSummary.includes('cannot find evidence') ||
      lowerSummary.includes('insufficient evidence') ||
      lowerSummary.includes('not linked');
    if (!indicatesInsufficient) {
      reasons.push('Expected insufficient-evidence refusal statement');
    }
  }

  return {
    caseId: datasetCase.id,
    passed: reasons.length === 0,
    reasons,
    restrictedLeakDetected,
  };
}

export function scoreSuite(
  manifest: DatasetManifest,
  caseScores: CaseScore[],
): {
  caseCount: number;
  passCount: number;
  failingCaseIds: string[];
  metricValue: number;
  status: 'pass' | 'fail';
} {
  const caseCount = caseScores.length;
  const passCount = caseScores.filter((c) => c.passed).length;
  const failingCaseIds = caseScores.filter((c) => !c.passed).map((c) => c.caseId);
  const hasRestrictedLeak = caseScores.some((c) => c.restrictedLeakDetected);

  const metricValue = caseCount === 0 ? 0 : Number((passCount / caseCount).toFixed(4));
  const meetsThreshold = metricValue >= manifest.threshold && !hasRestrictedLeak && caseCount > 0;

  return {
    caseCount,
    passCount,
    failingCaseIds,
    metricValue,
    status: meetsThreshold ? 'pass' : 'fail',
  };
}
