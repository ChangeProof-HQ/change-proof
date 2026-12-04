/**
 * Pure, deterministic coverage calculator (`FEAT-003`, `NFR-006`, `NFR-034`).
 * Imports no agent or model code, performs no network, clock, or random access.
 * Produces byte-identical output for identical persisted inputs regardless of input order.
 */

import { compareArtifactsCanonical, compareGapsCanonical } from './gaps';
import type {
  CoverageCalculationInput,
  CoverageGap,
  CoverageStatus,
  CoverageSummary,
  ImpactArtifact,
} from './types';

/**
 * An artifact counts as covered only when its stored access status is `available`
 * and its disposition is an explicit `affected` or `not_affected` decision (`FEAT-003`).
 * Non-available artifacts remain in the denominator and never count as covered.
 */
export function isArtifactCovered(artifact: ImpactArtifact): boolean {
  return (
    artifact.accessStatus === 'available' &&
    (artifact.disposition === 'affected' || artifact.disposition === 'not_affected')
  );
}

function roundCoveragePercent(coveredCount: number, artifactCount: number): number {
  if (artifactCount <= 0) {
    return 0;
  }
  return Math.round((coveredCount / artifactCount) * 10000) / 100;
}

function buildStatementLines(params: {
  coveragePercent: number;
  coveredCount: number;
  artifactCount: number;
  coverageThreshold: number;
  isComplete: boolean;
  openGapCount: number;
  allNotAffectedWarning: boolean;
  certificateExpiryEvaluation: 'evaluated' | 'not_evaluated';
  isPartialCoverage: boolean;
  isStale: boolean;
  gaps: readonly CoverageGap[];
}): string[] {
  const lines: string[] = [
    `Coverage: ${params.coveragePercent}% (${params.coveredCount}/${params.artifactCount} artifacts covered; threshold ${params.coverageThreshold}%).`,
    `Status: ${params.isStale ? 'Stale' : params.isComplete ? 'Complete' : 'Incomplete'} (${params.openGapCount} open gap${params.openGapCount === 1 ? '' : 's'}).`,
  ];

  if (params.isStale) {
    lines.push(
      'Notice: Linked artifacts changed after the assessment; re-scan before relying on this coverage statement.',
    );
  }

  if (params.allNotAffectedWarning) {
    lines.push('Warning: All linked artifacts are marked Not Affected.');
  }

  if (params.certificateExpiryEvaluation === 'not_evaluated') {
    lines.push(
      'Notice: Implementation date is missing; certificate expiry checks are Not evaluated and coverage is partial.',
    );
  } else if (params.isPartialCoverage) {
    lines.push('Notice: Latest discovery run was partial; coverage is reported as partial.');
  }

  for (const gap of params.gaps) {
    const refPart = gap.artifactRef ? ` (${gap.artifactRef})` : '';
    const notePart =
      gap.status !== 'open' && gap.resolutionNote ? ` — Note: ${gap.resolutionNote}` : '';
    lines.push(
      `Gap [${gap.status}] [${gap.severity}] ${gap.gapType}${refPart}: ${gap.description}${notePart}`,
    );
  }

  return lines;
}

/**
 * Pure deterministic coverage calculation from persisted change, artifact, gap, and threshold inputs.
 */
export function calculateCoverage(input: CoverageCalculationInput): CoverageSummary {
  const sortedArtifacts = [...input.artifacts].sort(compareArtifactsCanonical);
  const sortedGaps = [...input.gaps].sort(compareGapsCanonical);

  const artifactCount = sortedArtifacts.length;
  let readableCount = 0;
  let coveredCount = 0;
  let undispositionedCount = 0;
  let unreadableCount = 0;
  let affectedCount = 0;
  let notAffectedCount = 0;

  for (const artifact of sortedArtifacts) {
    if (artifact.accessStatus !== 'available') {
      unreadableCount += 1;
      continue;
    }
    readableCount += 1;
    if (artifact.disposition === 'affected') {
      affectedCount += 1;
      coveredCount += 1;
    } else if (artifact.disposition === 'not_affected') {
      notAffectedCount += 1;
      coveredCount += 1;
    } else {
      undispositionedCount += 1;
    }
  }

  const coveragePercent = roundCoveragePercent(coveredCount, artifactCount);
  const meetsThreshold = artifactCount > 0 && coveragePercent >= input.coverageThreshold;

  let openGapCount = 0;
  for (const gap of sortedGaps) {
    if (gap.status === 'open') {
      openGapCount += 1;
    }
  }

  const isComplete = meetsThreshold && openGapCount === 0;
  const isStale = input.change.coverageStatus === 'stale';
  const coverageStatus: CoverageStatus = isStale
    ? 'stale'
    : isComplete
      ? 'complete'
      : 'incomplete';
  const packetBlocked = !isComplete || isStale;
  const allNotAffectedWarning =
    artifactCount > 0 && sortedArtifacts.every((a) => a.disposition === 'not_affected');
  const certificateExpiryEvaluation = input.change.implementationDate
    ? 'evaluated'
    : 'not_evaluated';
  const isPartialCoverage = !input.change.implementationDate || input.latestRunStatus === 'partial';

  const statementLines = buildStatementLines({
    coveragePercent,
    coveredCount,
    artifactCount,
    coverageThreshold: input.coverageThreshold,
    isComplete,
    openGapCount,
    allNotAffectedWarning,
    certificateExpiryEvaluation,
    isPartialCoverage,
    isStale,
    gaps: sortedGaps,
  });

  return {
    changeId: input.change.id,
    artifactCount,
    readableCount,
    coveredCount,
    undispositionedCount,
    unreadableCount,
    affectedCount,
    notAffectedCount,
    coveragePercent,
    coverageThreshold: input.coverageThreshold,
    meetsThreshold,
    openGapCount,
    totalGapCount: sortedGaps.length,
    isComplete,
    coverageStatus,
    packetBlocked,
    allNotAffectedWarning,
    certificateExpiryEvaluation,
    isPartialCoverage,
    gaps: sortedGaps,
    statementLines,
  };
}
