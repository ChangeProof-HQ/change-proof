/**
 * Pure, deterministic gap detection and reconciliation (`FEAT-003`, `NFR-006`, `NFR-034`).
 * Imports no agent/model code, performs no network, clock, or random access.
 * Never includes restricted artifact titles or content in gap descriptions.
 */

import { isPartRequiredForChangeType } from '../change-impact';
import type {
  CoverageGap,
  CoverageGapSeverity,
  CoverageGapType,
  DetectedGapSpec,
  GapDetectionInput,
  ImpactArtifact,
} from './types';

const MS_PER_DAY = 86_400_000;

const SEVERITY_RANK: Record<CoverageGapSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export function compareStringsCanonical(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Canonical comparator for `ImpactArtifact` rows (independent of discovery order).
 */
export function compareArtifactsCanonical(a: ImpactArtifact, b: ImpactArtifact): number {
  const byType = compareStringsCanonical(a.artifactType, b.artifactType);
  if (byType !== 0) return byType;
  const byRef = compareStringsCanonical(a.artifactRef, b.artifactRef);
  if (byRef !== 0) return byRef;
  return compareStringsCanonical(a.id, b.id);
}

/**
 * Canonical comparator for `CoverageGap` and `DetectedGapSpec` items.
 */
export function compareGapsCanonical<
  T extends {
    gapType: CoverageGapType;
    severity: CoverageGapSeverity;
    artifactRef?: string;
    id?: string;
  },
>(a: T, b: T): number {
  const bySeverity = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
  if (bySeverity !== 0) return bySeverity;
  const byType = compareStringsCanonical(a.gapType, b.gapType);
  if (byType !== 0) return byType;
  const byRef = compareStringsCanonical(a.artifactRef ?? '', b.artifactRef ?? '');
  if (byRef !== 0) return byRef;
  return compareStringsCanonical(a.id ?? '', b.id ?? '');
}

export function gapIdentityKey(gapType: CoverageGapType, artifactRef?: string): string {
  return `${gapType}::${artifactRef ?? ''}`;
}

/**
 * Deterministically detects coverage gaps from persisted change, artifact, and config inputs.
 * Never reads `artifact.title` or any restricted content (`NFR-034`).
 */
export function detectGaps(input: GapDetectionInput): DetectedGapSpec[] {
  const detected: DetectedGapSpec[] = [];
  const sortedArtifacts = [...input.artifacts].sort(compareArtifactsCanonical);

  if (sortedArtifacts.length === 0) {
    detected.push({
      gapType: 'unlinked_artifact',
      description: 'No artifacts linked to this change.',
      severity: 'high',
    });
  }

  if (
    isPartRequiredForChangeType(input.change.changeType) &&
    (!input.change.partId || input.change.partId.trim().length === 0)
  ) {
    detected.push({
      gapType: 'missing_part',
      description: 'Change has no linked part record.',
      severity: 'high',
    });
  }

  // FEAT-009/FEAT-010: when the registry is consulted, a part-linked change
  // reports its supplier and certification coverage explicitly.
  if (input.change.partId && input.registryCoverage) {
    if (input.registryCoverage.missingSupplier) {
      detected.push({
        gapType: 'missing_supplier',
        description: 'The linked part has no active supplier on record.',
        severity: 'high',
      });
    }
    if (input.registryCoverage.missingCertification) {
      detected.push({
        gapType: 'expiring_certification',
        artifactRef: `certification:${input.change.partId}`,
        description:
          'No certification is on file for the linked part or its suppliers; the certificate gap cannot be cleared.',
        severity: 'high',
      });
    }
  }

  if (input.latestRunPartialReasons && input.latestRunPartialReasons.length > 0) {
    detected.push({
      gapType: 'unlinked_artifact',
      artifactRef: 'scope:discovery',
      description:
        'Discovery scope was partial; some linked artifacts may not have been enumerated.',
      severity: 'medium',
    });
  }

  const referenceMs = Date.parse(input.referenceTime);
  const staleWindowMs = input.config.staleDocumentDays * MS_PER_DAY;
  const implDateMs = input.change.implementationDate
    ? Date.parse(input.change.implementationDate)
    : Number.NaN;

  for (const artifact of sortedArtifacts) {
    if (artifact.accessStatus !== 'available') {
      const severity: CoverageGapSeverity =
        artifact.accessStatus === 'restricted' || artifact.accessStatus === 'missing'
          ? 'high'
          : 'medium';
      detected.push({
        gapType: 'unreadable_artifact',
        artifactRef: artifact.artifactRef,
        description: `Artifact ${artifact.artifactType} (${artifact.artifactRef}) has access status "${artifact.accessStatus}" and cannot be read.`,
        severity,
      });
      continue;
    }

    if (artifact.disposition === 'unknown' || artifact.disposition === 'deferred') {
      detected.push({
        gapType: 'missing_disposition',
        artifactRef: artifact.artifactRef,
        description: `Artifact ${artifact.artifactType} (${artifact.artifactRef}) has disposition "${artifact.disposition}" and requires an explicit affected or not_affected decision.`,
        severity: artifact.severity,
      });
    }

    if (artifact.disposition === 'affected' && !artifact.ownerId) {
      detected.push({
        gapType: 'missing_owner',
        artifactRef: artifact.artifactRef,
        description: `Affected artifact ${artifact.artifactType} (${artifact.artifactRef}) has no assigned owner.`,
        severity: 'medium',
      });
    }

    if (
      artifact.disposition === 'affected' &&
      artifact.requiredAction &&
      artifact.requiredAction.trim().length > 0 &&
      !artifact.evidenceUrl
    ) {
      detected.push({
        gapType: 'missing_evidence',
        artifactRef: artifact.artifactRef,
        description: `Affected artifact ${artifact.artifactType} (${artifact.artifactRef}) has a required action without an evidence link.`,
        severity: artifact.severity === 'critical' ? 'critical' : 'high',
      });
    }

    if (artifact.artifactType === 'confluence_page' || artifact.artifactType === 'external_link') {
      const verifiedAt = artifact.lastVerifiedAt ?? artifact.accessStatusCheckedAt;
      const verifiedMs = Date.parse(verifiedAt);
      if (
        Number.isFinite(referenceMs) &&
        Number.isFinite(verifiedMs) &&
        referenceMs - verifiedMs > staleWindowMs
      ) {
        detected.push({
          gapType: 'stale_document',
          artifactRef: artifact.artifactRef,
          description: `Artifact ${artifact.artifactType} (${artifact.artifactRef}) has not been verified within the ${input.config.staleDocumentDays}-day freshness window.`,
          severity: 'medium',
        });
      }
    }

    if (artifact.artifactType === 'certification_record' && Number.isFinite(implDateMs)) {
      const expiry = input.certificationExpiries?.find(
        (entry) => entry.artifactRef === artifact.artifactRef,
      );
      if (expiry) {
        const expiresMs = Date.parse(expiry.expiresAt);
        if (Number.isFinite(expiresMs) && expiresMs < implDateMs) {
          detected.push({
            gapType: 'expiring_certification',
            artifactRef: artifact.artifactRef,
            description: `Certification ${artifact.artifactRef} expires before the planned implementation date.`,
            severity: 'high',
          });
        } else if (
          expiry.effectiveStatus === 'expired' ||
          expiry.effectiveStatus === 'revoked' ||
          expiry.effectiveStatus === 'unverified'
        ) {
          // FEAT-010: an unverified, expired, or revoked certificate cannot clear a gap.
          detected.push({
            gapType: 'expiring_certification',
            artifactRef: artifact.artifactRef,
            description: `Certification ${artifact.artifactRef} is ${expiry.effectiveStatus} and cannot clear a coverage gap.`,
            severity: 'high',
          });
        }
      }
    }
    if (artifact.artifactType === 'certification_record') {
      const expiry = input.certificationExpiries?.find(
        (entry) => entry.artifactRef === artifact.artifactRef,
      );
      // FEAT-010: a flagged certificate linked to the change keeps an open gap until its
      // evidence is cleared or the gap is accepted; a superseded record raises no gap.
      if (expiry?.documentStatus === 'incorrect' && expiry.effectiveStatus !== 'superseded') {
        detected.push({
          gapType: 'incorrect_certificate',
          artifactRef: artifact.artifactRef,
          description: `Certification ${artifact.artifactRef} is flagged as an incorrect document and cannot clear a gap until replacement evidence is verified.`,
          severity: 'high',
        });
      }
    }
  }

  return detected.sort(compareGapsCanonical);
}

export interface ReconcileGapsParams {
  changeId: string;
  runId: string;
  detected: readonly DetectedGapSpec[];
  existing: readonly CoverageGap[];
  now: string;
  resolvedBy: string;
  generateId: () => string;
}

export interface ReconcileGapsResult {
  toInsert: CoverageGap[];
  toUpdate: CoverageGap[];
  allGaps: CoverageGap[];
}

/**
 * Reconciles newly detected gaps against existing `CoverageGap` rows for a change:
 * - Preserves `resolved` and `accepted` decisions.
 * - Updates still-open gaps with the latest `runId`, `description`, and `severity`.
 * - Auto-resolves previously `open` gaps whose condition is no longer detected.
 * - Inserts newly detected gaps as `open`.
 */
export function reconcileGaps(params: ReconcileGapsParams): ReconcileGapsResult {
  const existingByKey = new Map<string, CoverageGap>();
  for (const gap of params.existing) {
    existingByKey.set(gapIdentityKey(gap.gapType, gap.artifactRef), gap);
  }

  const detectedByKey = new Map<string, DetectedGapSpec>();
  for (const spec of params.detected) {
    detectedByKey.set(gapIdentityKey(spec.gapType, spec.artifactRef), spec);
  }

  const toInsert: CoverageGap[] = [];
  const toUpdate: CoverageGap[] = [];
  const allGaps: CoverageGap[] = [];

  for (const [key, spec] of detectedByKey.entries()) {
    const prev = existingByKey.get(key);
    if (!prev) {
      const created: CoverageGap = {
        id: params.generateId(),
        runId: params.runId,
        changeId: params.changeId,
        gapType: spec.gapType,
        ...(spec.artifactRef ? { artifactRef: spec.artifactRef } : {}),
        description: spec.description,
        severity: spec.severity,
        status: 'open',
        createdAt: params.now,
      };
      toInsert.push(created);
      allGaps.push(created);
    } else if (prev.status === 'open') {
      const updated: CoverageGap = {
        ...prev,
        runId: params.runId,
        description: spec.description,
        severity: spec.severity,
      };
      toUpdate.push(updated);
      allGaps.push(updated);
    } else {
      allGaps.push(prev);
    }
  }

  for (const [key, prev] of existingByKey.entries()) {
    if (detectedByKey.has(key)) {
      continue;
    }
    if (prev.status === 'open') {
      const autoResolved: CoverageGap = {
        ...prev,
        status: 'resolved',
        resolvedBy: params.resolvedBy,
        resolvedAt: params.now,
        resolutionNote: 'Condition resolved automatically on coverage recalculation.',
      };
      toUpdate.push(autoResolved);
      allGaps.push(autoResolved);
    } else {
      allGaps.push(prev);
    }
  }

  allGaps.sort(compareGapsCanonical);
  return { toInsert, toUpdate, allGaps };
}
