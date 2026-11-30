import type { RawTeamworkGraphEdge, RawTeamworkGraphResponse } from './schemas';

/**
 * Domain models mapped from validated Teamwork Graph responses.
 */

export interface GraphRelationship {
  sourceAri: string;
  targetAri: string;
  targetType: string;
  relationshipType: string;
  targetTitle?: string;
}

export interface GraphCoverageGap {
  missingScope: string;
  affectedObjectTypes: string[];
  reason: string;
}

export interface TeamworkGraphResult {
  status: 'complete' | 'partial';
  relationships: GraphRelationship[];
  coverageGaps: GraphCoverageGap[];
}

export function mapGraphEdge(sourceAri: string, edge: RawTeamworkGraphEdge): GraphRelationship {
  return {
    sourceAri,
    targetAri: edge.node.ari,
    targetType: edge.node.objectType,
    relationshipType: edge.relationshipType,
    ...(edge.node.title ? { targetTitle: edge.node.title } : {}),
  };
}

export function extractGraphCoverageGaps(
  raw: RawTeamworkGraphResponse,
  requestedObjectTypes: string[],
): GraphCoverageGap[] {
  const gaps: GraphCoverageGap[] = [];

  for (const item of raw.data?.relationships?.missingScopes ?? []) {
    gaps.push({
      missingScope: item.scope,
      affectedObjectTypes:
        item.affectedObjectTypes.length > 0 ? item.affectedObjectTypes : requestedObjectTypes,
      reason: item.reason ?? `Missing Teamwork Graph scope: ${item.scope}`,
    });
  }

  for (const err of raw.errors ?? []) {
    const ext = err.extensions;
    const isScopeError =
      ext?.code === 'MISSING_SCOPE' ||
      ext?.code === 'INSUFFICIENT_SCOPES' ||
      ext?.code === 'FORBIDDEN' ||
      Boolean(ext?.missingScope) ||
      Boolean(ext?.missingScopes?.length);

    if (!isScopeError) {
      continue;
    }

    const scopes = [
      ...(ext?.missingScope ? [ext.missingScope] : []),
      ...(ext?.missingScopes ?? []),
    ];
    const resolvedScopes = scopes.length > 0 ? scopes : ['unknown_graph_scope'];
    const affected =
      ext?.affectedObjectTypes && ext.affectedObjectTypes.length > 0
        ? ext.affectedObjectTypes
        : requestedObjectTypes;

    for (const scope of resolvedScopes) {
      gaps.push({
        missingScope: scope,
        affectedObjectTypes: affected,
        reason: err.message,
      });
    }
  }

  return gaps;
}
