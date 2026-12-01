/**
 * NFR-034 and C-001 Section 7 impact artifact projection and redaction.
 *
 * Every artifact row leaving the MCP surface passes through `projectArtifactRow`.
 * A row is returned in full ONLY when `accessStatus === 'available'` AND the
 * requesting user can read the artifact. Every other case returns the strict
 * 8-field redacted projection with no title, relationships, disposition, or
 * content-bearing fields.
 */

import type { ImpactArtifact } from '../../services/change-impact';
import type { McpArtifactRow, RedactedImpactArtifact } from './types';

export function toRedactedArtifact(artifact: ImpactArtifact): RedactedImpactArtifact {
  return {
    id: artifact.id,
    changeId: artifact.changeId,
    artifactType: artifact.artifactType,
    artifactRef: artifact.artifactRef,
    accessStatus: artifact.accessStatus,
    accessStatusCheckedAt: artifact.accessStatusCheckedAt,
    accessStatusSource: artifact.accessStatusSource,
    accessStatusContext: artifact.accessStatusContext,
  };
}

export function projectArtifactRow(
  artifact: ImpactArtifact,
  callerCanRead: boolean,
): McpArtifactRow {
  if (artifact.accessStatus === 'available' && callerCanRead) {
    return { ...artifact };
  }
  return toRedactedArtifact(artifact);
}
