import type {
  AccessStatus,
  ArtifactDisposition,
  ArtifactRelationship,
  ArtifactType,
  ImpactArtifact,
  RiskLevel,
} from '../../services/change-impact';

/**
 * Single access-status redaction gate for all text leaving `src/agent`.
 * Specs: FEAT-006, NFR-017, NFR-034, C-001 (Section 7).
 *
 * Any artifact whose `accessStatus` is not `'available'` MUST expose only its
 * reference and access status — never title, excerpt, content, rationale,
 * requiredAction, or evidenceUrl.
 */

export const NON_AVAILABLE_STATUSES: readonly AccessStatus[] = [
  'restricted',
  'missing',
  'unavailable',
  'unverified',
  'unknown',
];

export const ACCESS_BLOCKED_NOTICE =
  'Access blocked: artifact is restricted, missing, or unreadable.';

export interface PromptArtifactAvailable {
  id: string;
  artifactType: ArtifactType;
  artifactRef: string;
  accessStatus: 'available';
  redacted: false;
  title: string;
  relationships: ArtifactRelationship[];
  source: ImpactArtifact['source'];
  disposition: ArtifactDisposition;
  severity: RiskLevel;
  ownerAssigned: boolean;
  ownerId?: string;
  evidenceStatus: 'present' | 'missing';
  excerpt?: string;
}

export interface PromptArtifactRedacted {
  id: string;
  artifactType: ArtifactType;
  artifactRef: string;
  accessStatus: Exclude<AccessStatus, 'available'>;
  redacted: true;
  relationships: ArtifactRelationship[];
  disposition: ArtifactDisposition;
  severity: RiskLevel;
  accessNotice: string;
}

export type PromptArtifactView = PromptArtifactAvailable | PromptArtifactRedacted;

export function isAccessAvailable(status: AccessStatus): status is 'available' {
  return status === 'available';
}

export function formatAccessBlockedNotice(status: AccessStatus): string {
  switch (status) {
    case 'restricted':
      return 'Access blocked: artifact is restricted for the current user.';
    case 'missing':
      return 'Access blocked: artifact is missing or deleted.';
    case 'unavailable':
      return 'Access blocked: source system is temporarily unavailable.';
    case 'unverified':
      return 'Access blocked: artifact readability could not be verified.';
    case 'unknown':
    default:
      return 'Access blocked: artifact access status is unknown.';
  }
}

/**
 * Filters an `ImpactArtifact` (plus optional Confluence/Jira excerpt) for prompt assembly.
 * Strips title, excerpt, and evidence details for any non-available accessStatus (NFR-034).
 */
export function filterArtifactForPrompt(
  artifact: ImpactArtifact,
  excerpt?: string,
): PromptArtifactView {
  if (!isAccessAvailable(artifact.accessStatus)) {
    return {
      id: artifact.id,
      artifactType: artifact.artifactType,
      artifactRef: artifact.artifactRef,
      accessStatus: artifact.accessStatus,
      redacted: true,
      relationships: [...artifact.relationships],
      disposition: artifact.disposition,
      severity: artifact.severity,
      accessNotice: formatAccessBlockedNotice(artifact.accessStatus),
    };
  }

  return {
    id: artifact.id,
    artifactType: artifact.artifactType,
    artifactRef: artifact.artifactRef,
    accessStatus: 'available',
    redacted: false,
    title: artifact.title ?? artifact.artifactRef,
    relationships: [...artifact.relationships],
    source: artifact.source,
    disposition: artifact.disposition,
    severity: artifact.severity,
    ownerAssigned: Boolean(artifact.ownerId),
    ...(artifact.ownerId ? { ownerId: artifact.ownerId } : {}),
    evidenceStatus: artifact.evidenceUrl ? 'present' : 'missing',
    ...(excerpt ? { excerpt } : {}),
  };
}

export interface CitationCandidate {
  id: string;
  artifactRef: string;
  accessStatus: AccessStatus;
  title?: string;
  excerpt?: string;
}

export interface FilteredCitation {
  id: string;
  artifactRef: string;
  accessStatus: AccessStatus;
  accessBlocked: boolean;
  title?: string;
  excerpt?: string;
  redactionNotice?: string;
}

/**
 * Filters a single citation at the output boundary.
 * Shared by agent drafting, Q&A, and MCP output builders (NFR-034).
 */
export function filterCitation(
  candidate: CitationCandidate,
  authoritativeAccessStatus?: AccessStatus,
): FilteredCitation {
  const effectiveStatus = authoritativeAccessStatus ?? candidate.accessStatus;
  if (!isAccessAvailable(effectiveStatus)) {
    return {
      id: candidate.id,
      artifactRef: candidate.artifactRef,
      accessStatus: effectiveStatus,
      accessBlocked: true,
      redactionNotice: formatAccessBlockedNotice(effectiveStatus),
    };
  }

  return {
    id: candidate.id,
    artifactRef: candidate.artifactRef,
    accessStatus: 'available',
    accessBlocked: false,
    ...(candidate.title ? { title: candidate.title } : {}),
    ...(candidate.excerpt ? { excerpt: candidate.excerpt } : {}),
  };
}

export interface RedactableFinding {
  id: string;
  artifactId: string;
  artifactRef: string;
  artifactType: ArtifactType;
  citation: string;
  proposedDisposition: ArtifactDisposition;
  severity: RiskLevel;
  rationale: string;
  accessStatus: AccessStatus;
  accessBlocked: boolean;
  redactionNotice?: string;
}

/**
 * Redacts a finding against authoritative artifact access statuses.
 * Even if the model echoed or hallucinated a title/content for a non-available artifact,
 * this gate strips it and replaces citation/rationale with reference + status only.
 */
export function filterFinding(
  finding: RedactableFinding,
  artifactsByRef: ReadonlyMap<string, ImpactArtifact>,
  artifactsById: ReadonlyMap<string, ImpactArtifact>,
): RedactableFinding {
  const matched = artifactsById.get(finding.artifactId) ?? artifactsByRef.get(finding.artifactRef);
  const effectiveStatus: AccessStatus = matched?.accessStatus ?? finding.accessStatus;

  if (!isAccessAvailable(effectiveStatus)) {
    const notice = formatAccessBlockedNotice(effectiveStatus);
    return {
      ...finding,
      artifactId: matched?.id ?? finding.artifactId,
      artifactRef: matched?.artifactRef ?? finding.artifactRef,
      artifactType: matched?.artifactType ?? finding.artifactType,
      citation: `${matched?.artifactRef ?? finding.artifactRef} [${effectiveStatus}]`,
      rationale: notice,
      accessStatus: effectiveStatus,
      accessBlocked: true,
      redactionNotice: notice,
    };
  }

  return {
    ...finding,
    artifactId: matched?.id ?? finding.artifactId,
    artifactRef: matched?.artifactRef ?? finding.artifactRef,
    artifactType: matched?.artifactType ?? finding.artifactType,
    accessStatus: 'available',
    accessBlocked: false,
  };
}
