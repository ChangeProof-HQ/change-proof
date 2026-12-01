/**
 * Handler for `get_coverage` MCP tool (`C-001` Section 6, `FEAT-007`).
 */

import { buildToolError, McpProtocolError } from '../errors';
import { paginateRows } from '../pagination';
import type {
  GetCoverageOutput,
  McpCallerContext,
  McpCitation,
  McpServerDependencies,
  McpToolResult,
} from '../types';
import { runToolPreflight } from './preflight';

export async function handleGetCoverage(
  deps: McpServerDependencies,
  ctx: McpCallerContext,
  args: { changeKey: string; pageToken?: string },
): Promise<McpToolResult<GetCoverageOutput>> {
  const preflight = await runToolPreflight(deps, ctx, 'get_coverage', args);
  if (!preflight.ok) {
    return preflight.result;
  }

  const { change, config } = preflight;

  try {
    const [latestRun, allOpenGaps] = await Promise.all([
      deps.readPort.getLatestCoverageRun(ctx, change.id),
      deps.readPort.listAllOpenGaps(ctx, change.id),
    ]);

    const openOnly = allOpenGaps.filter((gap) => gap.status === 'open');
    const page = paginateRows(openOnly, {
      tool: 'get_coverage',
      changeId: change.id,
      changeKey: change.jiraIssueKey,
      pageToken: args.pageToken,
    });

    const citations: McpCitation[] = [];
    for (const gap of page.items) {
      if (typeof gap.artifactRef === 'string' && gap.artifactRef.length > 0) {
        citations.push({ id: gap.id, ref: gap.artifactRef });
      }
    }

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

    const structuredContent: GetCoverageOutput = {
      changeId: change.id,
      changeKey: change.jiraIssueKey,
      ...(change.coveragePercent !== undefined ? { coveragePercent: change.coveragePercent } : {}),
      coverageThreshold: config.coverageThreshold,
      coverageStatus: change.coverageStatus,
      ...(change.lastScanAt !== undefined ? { lastScanAt: change.lastScanAt } : {}),
      latestRun: latestRun ?? null,
      gaps: page.items,
      citations,
      partial,
      partialReason,
      pageInfo: page.pageInfo,
    };

    const pctText =
      change.coveragePercent !== undefined ? `${change.coveragePercent}%` : 'not computed';
    const summaryText = `Coverage for ${change.jiraIssueKey}: ${pctText} (status=${change.coverageStatus}, threshold=${config.coverageThreshold}%, openGaps=${page.items.length})${
      page.pageInfo.nextPageToken ? ' (more available)' : ''
    }${partial ? ' [partial]' : ''}.`;

    deps.logger?.info('MCP get_coverage succeeded', {
      correlationId: ctx.correlationId,
      cloudId: ctx.cloudId,
      tool: 'get_coverage',
      changeId: change.id,
      openGapsReturned: page.items.length,
      partial,
    });

    return {
      content: [{ type: 'text', text: summaryText }],
      structuredContent,
    };
  } catch (err) {
    if (err instanceof McpProtocolError) {
      throw err;
    }
    deps.logger?.error('MCP get_coverage failed', {
      correlationId: ctx.correlationId,
      cloudId: ctx.cloudId,
      tool: 'get_coverage',
      error: err instanceof Error ? err.message : String(err),
    });
    return buildToolError('internal_error', ctx.correlationId);
  }
}
