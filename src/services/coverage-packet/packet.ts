/**
 * Pure, deterministic CCB packet assembly, coverage statement synthesis,
 * supersession detection, and CSV/redaction helpers (`FEAT-004`, `NFR-034`).
 * Imports no agent or model code, performs no network, clock, or random access.
 */

import { compareArtifactsCanonical, compareGapsCanonical, compareStringsCanonical } from './gaps';
import type {
  ChangeRecord,
  CoverageGap,
  CoverageSummary,
  ImpactArtifact,
  Packet,
  PacketArtifactItem,
  PacketConfluenceStatus,
  PacketCoverageStatement,
  PacketEvidenceLink,
  PacketPartSummary,
  PacketUnreadableArtifact,
} from './types';

export const PACKET_REGISTER_INLINE_LIMIT = 200;

function sanitizeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function isHttpUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Redacts non-available artifacts (`NFR-034`, `FEAT-004`) so titles, required actions,
 * and evidence URLs are never exposed when `accessStatus !== 'available'`.
 */
export function toPacketArtifactItem(artifact: ImpactArtifact): PacketArtifactItem {
  const isAvailable = artifact.accessStatus === 'available';
  return {
    id: artifact.id,
    artifactType: artifact.artifactType,
    artifactRef: artifact.artifactRef,
    ...(isAvailable && artifact.title !== undefined ? { title: artifact.title } : {}),
    relationships: [...artifact.relationships],
    accessStatus: artifact.accessStatus,
    disposition: artifact.disposition,
    severity: artifact.severity,
    ...(artifact.ownerId !== undefined ? { ownerId: artifact.ownerId } : {}),
    ...(isAvailable && artifact.requiredAction !== undefined
      ? { requiredAction: artifact.requiredAction }
      : {}),
    ...(isAvailable && artifact.evidenceUrl !== undefined
      ? { evidenceUrl: artifact.evidenceUrl }
      : {}),
  };
}

/**
 * Builds a deterministic UTF-8 CSV for registers exceeding 200 rows (`FEAT-004`).
 * Strictly omits titles, actions, and evidence URLs for non-available artifacts (`NFR-034`).
 */
export function buildRegisterCsv(artifacts: readonly ImpactArtifact[]): string {
  const sorted = [...artifacts].sort(compareArtifactsCanonical);
  const header = [
    'id',
    'artifactType',
    'artifactRef',
    'title',
    'relationships',
    'accessStatus',
    'disposition',
    'severity',
    'ownerId',
    'requiredAction',
    'evidenceUrl',
  ]
    .map(sanitizeCsvCell)
    .join(',');

  const rows = sorted.map((artifact) => {
    const item = toPacketArtifactItem(artifact);
    return [
      item.id,
      item.artifactType,
      item.artifactRef,
      item.title ?? '',
      item.relationships.join(';'),
      item.accessStatus,
      item.disposition,
      item.severity,
      item.ownerId ?? '',
      item.requiredAction ?? '',
      item.evidenceUrl ?? '',
    ]
      .map(sanitizeCsvCell)
      .join(',');
  });

  return [header, ...rows].join('\n');
}

/**
 * Extracts clickable HTTP/HTTPS evidence links from available artifacts in canonical order.
 */
export function extractEvidenceLinks(artifacts: readonly ImpactArtifact[]): PacketEvidenceLink[] {
  const sorted = [...artifacts].sort(compareArtifactsCanonical);
  const links: PacketEvidenceLink[] = [];

  for (const artifact of sorted) {
    if (artifact.accessStatus !== 'available') {
      continue;
    }
    if (!isHttpUrl(artifact.evidenceUrl)) {
      continue;
    }
    links.push({
      artifactId: artifact.id,
      artifactRef: artifact.artifactRef,
      url: artifact.evidenceUrl,
      label: artifact.title ? `${artifact.artifactRef}: ${artifact.title}` : artifact.artifactRef,
    });
  }

  return links.sort((a, b) => compareStringsCanonical(a.artifactId, b.artifactId));
}

/**
 * Synthesizes a deterministic coverage statement naming what was checked,
 * what was not checked, what could not be read and why, and all gaps (`FEAT-004`, `NFR-034`).
 */
export function synthesizeCoverageStatement(params: {
  summary: CoverageSummary;
  artifacts: readonly ImpactArtifact[];
  gaps: readonly CoverageGap[];
}): PacketCoverageStatement {
  const sortedArtifacts = [...params.artifacts].sort(compareArtifactsCanonical);
  const sortedGaps = [...params.gaps].sort(compareGapsCanonical);

  const unreadableArtifacts: PacketUnreadableArtifact[] = sortedArtifacts
    .filter((a) => a.accessStatus !== 'available')
    .map((a) => ({
      id: a.id,
      artifactType: a.artifactType,
      artifactRef: a.artifactRef,
      accessStatus: a.accessStatus,
      reason: `Access status is "${a.accessStatus}"; title and content are redacted.`,
    }));

  const headline = `Coverage ${params.summary.coveragePercent}% (${params.summary.coveredCount}/${params.summary.artifactCount} artifacts covered; threshold ${params.summary.coverageThreshold}%).`;

  const checkedSummary =
    `Checked ${params.summary.readableCount} readable artifact(s): ` +
    `${params.summary.affectedCount} affected, ${params.summary.notAffectedCount} not affected. ` +
    `Certificate expiry checks: ${params.summary.certificateExpiryEvaluation === 'evaluated' ? 'evaluated' : 'not evaluated'}.`;

  const notCheckedParts: string[] = [];
  if (params.summary.undispositionedCount > 0) {
    notCheckedParts.push(
      `${params.summary.undispositionedCount} readable artifact(s) still lack an explicit disposition`,
    );
  }
  if (params.summary.isPartialCoverage) {
    notCheckedParts.push(
      'direct Jira and Confluence links were checked; indirect Teamwork Graph discovery was skipped (partial scope)',
    );
  }
  if (params.summary.certificateExpiryEvaluation === 'not_evaluated') {
    notCheckedParts.push('certificate expiry was not evaluated');
  }
  const notCheckedSummary =
    notCheckedParts.length > 0
      ? `Not checked: ${notCheckedParts.join('; ')}.`
      : 'All readable artifacts have explicit dispositions and checks are complete.';

  const unreadableSummary =
    unreadableArtifacts.length > 0
      ? `${unreadableArtifacts.length} artifact(s) could not be read: ` +
        unreadableArtifacts.map((u) => `${u.artifactRef} (${u.accessStatus})`).join(', ') +
        '.'
      : 'All linked artifacts were readable at the time of assessment.';

  const lines: string[] = [headline, checkedSummary, notCheckedSummary, unreadableSummary];

  for (const gap of sortedGaps) {
    const refPart = gap.artifactRef ? ` (${gap.artifactRef})` : '';
    const notePart =
      gap.status !== 'open' && gap.resolutionNote ? ` — Note: ${gap.resolutionNote}` : '';
    lines.push(
      `Gap [${gap.status}] [${gap.severity}] ${gap.gapType}${refPart}: ${gap.description}${notePart}`,
    );
  }

  return {
    headline,
    checkedSummary,
    notCheckedSummary,
    unreadableSummary,
    unreadableArtifacts,
    gaps: sortedGaps,
    lines,
  };
}

/**
 * Checks whether an implementation date (YYYY-MM-DD) is in the past relative to UTC referenceTime.
 */
export function isImplementationDateRetrospective(
  implementationDate: string,
  referenceTime: string,
): boolean {
  const referenceDate = referenceTime.slice(0, 10);
  return implementationDate < referenceDate;
}

/**
 * Detects whether an existing packet has been superseded by subsequent register, gap,
 * scan run, or implementationDate changes (`FEAT-004`).
 */
export function detectPacketSupersession(params: {
  packet: Packet;
  change: ChangeRecord;
  artifacts: readonly ImpactArtifact[];
  gaps: readonly CoverageGap[];
  latestRunId?: string;
}): { isSuperseded: boolean; reasons: string[] } {
  const reasons: string[] = [];

  if (params.packet.status === 'superseded') {
    reasons.push('Packet was marked Superseded.');
  }
  if (params.latestRunId && params.packet.coverageRunId !== params.latestRunId) {
    reasons.push('A newer impact scan run completed after this packet was generated.');
  }
  if (
    params.change.updatedAt > params.packet.generatedAt &&
    params.change.status !== 'approved' &&
    !(params.change.status === 'in_review' && params.change.disposition === 'rejected')
  ) {
    reasons.push('Change record or implementation date changed after this packet was generated.');
  }
  if (params.artifacts.some((a) => a.updatedAt > params.packet.generatedAt)) {
    reasons.push(
      'Impact register artifacts or dispositions changed after this packet was generated.',
    );
  }
  if (
    params.gaps.some(
      (g) =>
        g.createdAt > params.packet.generatedAt ||
        (g.resolvedAt !== undefined && g.resolvedAt > params.packet.generatedAt),
    )
  ) {
    reasons.push('Coverage gaps changed after this packet was generated.');
  }

  return {
    isSuperseded: reasons.length > 0,
    reasons,
  };
}

export function buildPacketDocument(params: {
  packet: Packet;
  change: ChangeRecord;
  part: PacketPartSummary;
  coverageSummary: CoverageSummary;
  artifacts: readonly ImpactArtifact[];
  gaps: readonly CoverageGap[];
  referenceTime: string;
  supersededReasons: readonly string[];
  confluenceStatus: PacketConfluenceStatus;
}) {
  const sortedArtifacts = [...params.artifacts].sort(compareArtifactsCanonical);
  const registerTruncated = sortedArtifacts.length > PACKET_REGISTER_INLINE_LIMIT;
  const artifactSummary = sortedArtifacts
    .slice(0, PACKET_REGISTER_INLINE_LIMIT)
    .map(toPacketArtifactItem);
  const registerCsv = registerTruncated ? buildRegisterCsv(sortedArtifacts) : undefined;
  const evidenceLinks = extractEvidenceLinks(sortedArtifacts);
  const coverageStatement = synthesizeCoverageStatement({
    summary: params.coverageSummary,
    artifacts: sortedArtifacts,
    gaps: params.gaps,
  });

  const conditionalReasons: string[] = [];
  if (params.coverageSummary.openGapCount > 0) {
    conditionalReasons.push(
      `${params.coverageSummary.openGapCount} open coverage gap${params.coverageSummary.openGapCount === 1 ? '' : 's'}`,
    );
  }
  if (params.coverageSummary.unreadableCount > 0) {
    conditionalReasons.push(
      `${params.coverageSummary.unreadableCount} unreadable artifact${params.coverageSummary.unreadableCount === 1 ? '' : 's'} (restricted/missing)`,
    );
  }

  const implementationDate = params.change.implementationDate ?? '';
  const isRetrospective =
    implementationDate.length > 0 &&
    isImplementationDateRetrospective(implementationDate, params.referenceTime);

  const isStale = params.change.coverageStatus === 'stale';
  const staleReasons = isStale
    ? ['Linked artifacts changed after the assessment; coverage is stale.']
    : [];

  return {
    packet: params.packet,
    change: {
      id: params.change.id,
      jiraIssueKey: params.change.jiraIssueKey,
      title: params.change.title,
      changeType: params.change.changeType,
      riskLevel: params.change.riskLevel,
      disposition: params.change.disposition,
      status: params.change.status,
      ownerId: params.change.ownerId,
      implementationDate,
    },
    part: params.part,
    coverageSummary: params.coverageSummary,
    coverageStatement,
    isConditional: conditionalReasons.length > 0,
    conditionalReasons,
    isRetrospective,
    ...(isRetrospective
      ? {
          retrospectiveWarning: `Retrospective change: implementation date ${implementationDate} is in the past.`,
        }
      : {}),
    isSuperseded: params.packet.status === 'superseded' || params.supersededReasons.length > 0,
    supersededReasons: [...params.supersededReasons],
    isStale,
    staleReasons,
    artifactSummary,
    totalArtifactCount: sortedArtifacts.length,
    registerTruncated,
    ...(registerCsv !== undefined ? { registerCsv } : {}),
    evidenceLinks,
    confluenceStatus: params.confluenceStatus,
  };
}
