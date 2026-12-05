/**
 * `rovo:mcp` module registration and JSON-RPC 2.0 dispatcher implementing `C-001` (`FEAT-007`).
 *
 * Declares the two read-only tools (`get_change_impact`, `get_coverage`), validates
 * transport envelopes and tool arguments (`additionalProperties: false`), and binds
 * each tool to its handler.
 */

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { emitSafely } from '../../services/analytics';
import { JSON_RPC_ERRORS, jsonRpcError, McpProtocolError } from './errors';
import { handleGetChangeImpact } from './handlers/getChangeImpact';
import { handleGetCoverage } from './handlers/getCoverage';
import { decodePageToken } from './pagination';
import type {
  JsonRpcId,
  JsonRpcResponse,
  McpCallerContext,
  McpServerDependencies,
  McpToolDefinition,
  McpToolName,
  McpToolResult,
} from './types';

const DEFAULT_PROTOCOL_VERSION = '2025-03-26';

const ToolArgumentsSchema = z
  .object({
    changeKey: z.string(),
    pageToken: z.string().optional(),
  })
  .strict();

export const MCP_TOOL_DEFINITIONS: readonly McpToolDefinition[] = [
  {
    name: 'get_change_impact',
    description:
      'Read-only lookup returning a ChangeRecord and its paginated impact register with NFR-034 redaction.',
    inputSchema: {
      type: 'object',
      properties: {
        changeKey: {
          type: 'string',
          description: 'Uppercase Jira issue key for the change (e.g. PROJ-123).',
        },
        pageToken: {
          type: 'string',
          description: 'Opaque cursor returned as pageInfo.nextPageToken by an earlier call.',
        },
      },
      required: ['changeKey'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        change: { type: 'object' },
        artifacts: { type: 'array', items: { type: 'object' } },
        citations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              ref: { type: 'string' },
            },
            required: ['id', 'ref'],
          },
        },
        partial: { type: 'boolean' },
        partialReason: { type: ['string', 'null'] },
        pageInfo: {
          type: 'object',
          properties: {
            returned: { type: 'integer', minimum: 0 },
            nextPageToken: { type: ['string', 'null'] },
          },
          required: ['returned', 'nextPageToken'],
        },
      },
      required: ['change', 'artifacts', 'citations', 'partial', 'partialReason', 'pageInfo'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'get_coverage',
    description:
      'Read-only lookup returning the coverage statement, latest scan run, and paginated open gaps for a change.',
    inputSchema: {
      type: 'object',
      properties: {
        changeKey: {
          type: 'string',
          description: 'Uppercase Jira issue key for the change (e.g. PROJ-123).',
        },
        pageToken: {
          type: 'string',
          description: 'Opaque cursor returned as pageInfo.nextPageToken by an earlier call.',
        },
      },
      required: ['changeKey'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        changeId: { type: 'string' },
        changeKey: { type: 'string' },
        coveragePercent: { type: 'number', minimum: 0, maximum: 100 },
        coverageThreshold: { type: 'number', minimum: 0, maximum: 100 },
        coverageStatus: {
          type: 'string',
          enum: ['not_started', 'incomplete', 'complete', 'stale'],
        },
        lastScanAt: { type: 'string', format: 'date-time' },
        latestRun: { type: ['object', 'null'] },
        gaps: { type: 'array', items: { type: 'object' } },
        citations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              ref: { type: 'string' },
            },
            required: ['id', 'ref'],
          },
        },
        partial: { type: 'boolean' },
        partialReason: { type: ['string', 'null'] },
        pageInfo: {
          type: 'object',
          properties: {
            returned: { type: 'integer', minimum: 0 },
            nextPageToken: { type: ['string', 'null'] },
          },
          required: ['returned', 'nextPageToken'],
        },
      },
      required: [
        'changeId',
        'changeKey',
        'coverageThreshold',
        'coverageStatus',
        'latestRun',
        'gaps',
        'citations',
        'partial',
        'partialReason',
        'pageInfo',
      ],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
];

const TOOL_HANDLERS: Record<
  McpToolName,
  (
    deps: McpServerDependencies,
    ctx: McpCallerContext,
    args: { changeKey: string; pageToken?: string },
  ) => Promise<unknown>
> = {
  get_change_impact: handleGetChangeImpact,
  get_coverage: handleGetCoverage,
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidJsonRpcId(id: unknown): id is JsonRpcId {
  return id === null || typeof id === 'string' || typeof id === 'number';
}

export interface McpServer {
  handleJsonRpc(
    rawRequest: unknown,
    caller: { cloudId?: string; accountId?: string; correlationId?: string },
  ): Promise<JsonRpcResponse | null>;
}

export function createMcpServer(deps: McpServerDependencies): McpServer {
  return {
    async handleJsonRpc(
      rawRequest: unknown,
      caller: { cloudId?: string; accountId?: string; correlationId?: string },
    ): Promise<JsonRpcResponse | null> {
      if (!isPlainObject(rawRequest)) {
        return jsonRpcError(null, JSON_RPC_ERRORS.INVALID_REQUEST, 'Malformed JSON-RPC request.');
      }

      const rawId = rawRequest.id;
      const id: JsonRpcId = isValidJsonRpcId(rawId) ? rawId : null;

      if (
        rawRequest.jsonrpc !== '2.0' ||
        typeof rawRequest.method !== 'string' ||
        rawRequest.method.length === 0 ||
        (rawId !== undefined && !isValidJsonRpcId(rawId))
      ) {
        return jsonRpcError(id, JSON_RPC_ERRORS.INVALID_REQUEST, 'Invalid JSON-RPC 2.0 envelope.');
      }

      const method = rawRequest.method;

      // C-001 Section 4: Unauthenticated connections are refused before tool discovery.
      if (
        typeof caller.cloudId !== 'string' ||
        caller.cloudId.length === 0 ||
        typeof caller.accountId !== 'string' ||
        caller.accountId.length === 0
      ) {
        return jsonRpcError(
          id,
          JSON_RPC_ERRORS.INVALID_REQUEST,
          'Authentication required for MCP access.',
        );
      }

      const ctx: McpCallerContext = {
        cloudId: caller.cloudId,
        accountId: caller.accountId,
        correlationId:
          typeof caller.correlationId === 'string' && caller.correlationId.length > 0
            ? caller.correlationId
            : randomUUID(),
      };

      if (method === 'notifications/initialized') {
        return null;
      }

      if (method === 'initialize') {
        const params = isPlainObject(rawRequest.params) ? rawRequest.params : {};
        const protocolVersion =
          typeof params.protocolVersion === 'string' && params.protocolVersion.length > 0
            ? params.protocolVersion
            : DEFAULT_PROTOCOL_VERSION;
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion,
            capabilities: {
              tools: {},
            },
            serverInfo: {
              name: 'changeproof-mcp',
              version: '1.0.0',
            },
          },
        };
      }

      if (method === 'tools/list') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            tools: MCP_TOOL_DEFINITIONS,
          },
        };
      }

      if (method === 'tools/call') {
        if (!isPlainObject(rawRequest.params) || typeof rawRequest.params.name !== 'string') {
          return jsonRpcError(
            id,
            JSON_RPC_ERRORS.INVALID_PARAMS,
            'Invalid tools/call parameters: tool name is required.',
          );
        }

        const toolName = rawRequest.params.name;
        if (toolName !== 'get_change_impact' && toolName !== 'get_coverage') {
          return jsonRpcError(
            id,
            JSON_RPC_ERRORS.METHOD_NOT_FOUND,
            `Unknown tool '${toolName}'. ChangeProof MCP surface is read-only and exposes only get_change_impact and get_coverage.`,
          );
        }

        const rawArgs = rawRequest.params.arguments ?? {};
        if (!isPlainObject(rawArgs)) {
          return jsonRpcError(
            id,
            JSON_RPC_ERRORS.INVALID_PARAMS,
            'Tool arguments must be an object.',
          );
        }

        const parsedArgs = ToolArgumentsSchema.safeParse(rawArgs);
        if (!parsedArgs.success) {
          return jsonRpcError(
            id,
            JSON_RPC_ERRORS.INVALID_PARAMS,
            'Invalid or undeclared tool arguments. ChangeProof MCP tools are read-only and accept only changeKey and optional pageToken.',
          );
        }

        if (parsedArgs.data.pageToken !== undefined) {
          try {
            decodePageToken(parsedArgs.data.pageToken, {
              tool: toolName,
              changeKey: parsedArgs.data.changeKey,
            });
          } catch (err) {
            if (err instanceof McpProtocolError) {
              return jsonRpcError(id, err.code, err.message, err.data);
            }
            return jsonRpcError(id, JSON_RPC_ERRORS.INVALID_PARAMS, 'Invalid pageToken.');
          }
        }

        try {
          const handler = TOOL_HANDLERS[toolName];
          const toolStartedMs = Date.now();
          const result = (await handler(deps, ctx, parsedArgs.data)) as McpToolResult;
          const structured = result.structuredContent as Record<string, unknown>;
          const isError = result.isError === true;
          const errorCode =
            isError &&
            structured.error &&
            typeof structured.error === 'object' &&
            'code' in structured.error &&
            typeof (structured.error as { code?: unknown }).code === 'string'
              ? (structured.error as { code: string }).code
              : undefined;
          const pageInfo = structured.pageInfo;
          const returned =
            pageInfo && typeof pageInfo === 'object' && 'returned' in pageInfo
              ? Number((pageInfo as { returned?: unknown }).returned)
              : Array.isArray(structured.gaps)
                ? structured.gaps.length
                : 0;

          await emitSafely(deps.analytics, {
            cloudId: ctx.cloudId,
            correlationId: ctx.correlationId,
            actorId: ctx.accountId,
            eventId: `mcp-tool:${ctx.correlationId}:${toolName}`,
            event: {
              name: 'mcp_tool_invoked',
              payload: {
                tool_name: toolName,
                outcome: isError ? 'error' : 'success',
                ...(errorCode ? { error_code: errorCode } : {}),
                latency_ms: Math.max(0, Date.now() - toolStartedMs),
                result_count: Number.isFinite(returned) ? returned : 0,
              },
            },
          });

          return {
            jsonrpc: '2.0',
            id,
            result,
          };
        } catch (err) {
          if (err instanceof McpProtocolError) {
            return jsonRpcError(id, err.code, err.message, err.data);
          }
          return jsonRpcError(
            id,
            JSON_RPC_ERRORS.INTERNAL_ERROR,
            'Unexpected server fault before a tool result could be formed.',
          );
        }
      }

      return jsonRpcError(
        id,
        JSON_RPC_ERRORS.METHOD_NOT_FOUND,
        `Unknown method '${method}'. ChangeProof MCP surface is read-only.`,
      );
    },
  };
}
