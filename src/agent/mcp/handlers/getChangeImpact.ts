/**
 * Handler for `get_change_impact` MCP tool (`C-001` Section 5, `FEAT-007`, `NFR-034`).
 */

import { buildToolError, McpProtocolError } from '../errors';
import { paginateRows } from '../pagination';
import { projectArtifactRow } from '../redaction';
import type {
  GetChangeImpactOutput,
  McpArtifactRow,
  McpCallerContext,
  McpCitation,
  McpServerDependencies,
  McpToolResult,
} from '../types';
import { runToolPreflight } from './preflight';

export async function handleGetChangeImpact(
  deps: McpServerDependencies,
  ctx: McpCallerContext,
  args: { changeKey: string; pageToken?: string },
): Promise<McpToolResult<GetChangeImpactOutput>> {
  const preflight = await runToolPreflight(deps, ctx, 'get_change_impact', args);
  if (!preflight.ok) {
    return preflight.result;
  }

  const { change } = preflight;

  try {
    const [allArtifacts, latestRun] = await Promise.all([
      deps.readPort.listAllArtifacts(ctx, change.id),
      deps.readPort.getLatestCoverageRun(ctx, change.id),
    ]);

    const page = paginateRows(allArtifacts, {
      tool: 'get_change_impact',
      changeId: change.id,
      changeKey: change.jiraIssueKey,
      pageToken: args.pageToken,
    });

    const artifacts: McpArtifactRow[] = await Promise.all(
      page.items.map(async (artifact) => {
        if (artifact.accessStatus !== 'available') {
          return projectArtifactRow(artifact, false);
        }
        const canRead = await deps.accessPort.canReadArtifact(ctx, artifact);
        return projectArtifactRow(artifact, canRead);
      }),
    );

    const citations: McpCitation[] = artifacts.map((row) => ({
      id: row.id,
      ref: row.artifactRef,
    }));

    let partial = false;
    let partialReason: string | null = null;
    if (latestRun?.status === 'partial') {
      partial = true;
      const reasons = await deps.readPort.getPartialReasons(ctx, change.id, latestRun.id);
      partialReason =
        reasons.length > 0
          ? reasons.join('; ')
          : 'Impact scan completed partially; some sources could not be traversed.';
    }

    const summaryText = `Change ${change.jiraIssueKey}: ${artifacts.length} impact artifact(s) returned${
      page.pageInfo.nextPageToken ? ' (more available)' : ''
    }${partial ? ' [partial]' : ''}.`;

    deps.logger?.info('MCP get_change_impact succeeded', {
      correlationId: ctx.correlationId,
      cloudId: ctx.cloudId,
      tool: 'get_change_impact',
      changeId: change.id,
      returned: artifacts.length,
      partial,
    });

    return {
      content: [{ type: 'text', text: summaryText }],
      structuredContent: {
        change,
        artifacts,
        citations,
        partial,
        partialReason,
        pageInfo: page.pageInfo,
      },
    };
  } catch (err) {
    if (err instanceof McpProtocolError) {
      throw err;
    }
    deps.logger?.error('MCP get_change_impact failed', {
      correlationId: ctx.correlationId,
      cloudId: ctx.cloudId,
      tool: 'get_change_impact',
      error: err instanceof Error ? err.message : String(err),
    });
    return buildToolError('internal_error', ctx.correlationId);
  }
}
