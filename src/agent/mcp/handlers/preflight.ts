/**
 * Shared preflight checks for MCP tool handlers following C-001 Section 10.5 precedence:
 * 1. Installation enablement (`mcp_disabled`)
 * 2. Semantic input validation (`invalid_change_key`)
 * 3. Rate limit (`rate_limited`)
 * 4. Change resolution (`change_not_found`)
 * 5. Authorization & Jira existence (`change_not_found` / `permission_denied`)
 */

import type { ChangeRecord } from '../../../services/change-impact';
import type { AppConfig } from '../../../services/config';
import {
  buildToolError,
  CHANGE_KEY_MAX_LENGTH,
  CHANGE_KEY_PATTERN,
} from '../errors';
import { decodePageToken } from '../pagination';
import type {
  McpCallerContext,
  McpServerDependencies,
  McpToolErrorResult,
  McpToolName,
} from '../types';

const CHANGE_KEY_REGEX = new RegExp(CHANGE_KEY_PATTERN);
const DEFAULT_MCP_PER_USER_LIMIT = 60;
const DEFAULT_MCP_PER_SITE_LIMIT = 300;
const DEFAULT_MCP_WINDOW_SECONDS = 60;

export type PreflightSuccess = {
  ok: true;
  config: Pick<AppConfig, 'mcpEnabled' | 'coverageThreshold'>;
  change: ChangeRecord;
};

export type PreflightFailure = {
  ok: false;
  result: McpToolErrorResult;
};

export async function runToolPreflight(
  deps: McpServerDependencies,
  ctx: McpCallerContext,
  tool: McpToolName,
  args: { changeKey: string; pageToken?: string },
): Promise<PreflightSuccess | PreflightFailure> {
  // 1. Installation enablement (highest precedence after auth/request validation)
  const config = await deps.readPort.getConfig(ctx);
  if (!config || !config.mcpEnabled) {
    return {
      ok: false,
      result: buildToolError('mcp_disabled', ctx.correlationId),
    };
  }

  // 2. Semantic input validation
  if (
    args.changeKey.length > CHANGE_KEY_MAX_LENGTH ||
    !CHANGE_KEY_REGEX.test(args.changeKey)
  ) {
    return {
      ok: false,
      result: buildToolError('invalid_change_key', ctx.correlationId),
    };
  }

  // 3. Rate limit (per-user and per-installation, NFR-023)
  const perUserLimit = deps.rateLimitConfig?.perUserLimit ?? DEFAULT_MCP_PER_USER_LIMIT;
  const perSiteLimit = deps.rateLimitConfig?.perSiteLimit ?? DEFAULT_MCP_PER_SITE_LIMIT;
  const windowSeconds = deps.rateLimitConfig?.windowSeconds ?? DEFAULT_MCP_WINDOW_SECONDS;

  const userDecision = await deps.rateLimiter.consume(
    `mcp:user:${ctx.cloudId}:${ctx.accountId}`,
    perUserLimit,
    windowSeconds,
  );
  if (!userDecision.allowed) {
    return {
      ok: false,
      result: buildToolError('rate_limited', ctx.correlationId, {
        retryAfterSeconds: userDecision.retryAfterSeconds,
      }),
    };
  }

  const siteDecision = await deps.rateLimiter.consume(
    `mcp:site:${ctx.cloudId}`,
    perSiteLimit,
    windowSeconds,
  );
  if (!siteDecision.allowed) {
    return {
      ok: false,
      result: buildToolError('rate_limited', ctx.correlationId, {
        retryAfterSeconds: siteDecision.retryAfterSeconds,
      }),
    };
  }

  // 4. Change resolution (deleted/orphaned changes are not current changes)
  const change = await deps.readPort.findChangeByIssueKey(ctx, args.changeKey);
  if (!change || change.status === 'orphaned') {
    return {
      ok: false,
      result: buildToolError('change_not_found', ctx.correlationId),
    };
  }

  // 5. Authorization & live Jira existence
  const verdict = await deps.accessPort.checkChangeAccess(ctx, change);
  if (verdict === 'not_found') {
    return {
      ok: false,
      result: buildToolError('change_not_found', ctx.correlationId),
    };
  }
  if (verdict === 'forbidden') {
    return {
      ok: false,
      result: buildToolError('permission_denied', ctx.correlationId),
    };
  }

  // Verify pageToken changeId binding once change is resolved and authorized
  if (args.pageToken !== undefined) {
    decodePageToken(args.pageToken, {
      tool,
      changeKey: args.changeKey,
      changeId: change.id,
    });
  }

  return {
    ok: true,
    config,
    change,
  };
}
