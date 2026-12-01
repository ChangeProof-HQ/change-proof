/**
 * Protocol (JSON-RPC 2.0) and Tool error builders conforming to C-001 Section 10.
 */

import type {
  JsonRpcErrorResponse,
  JsonRpcId,
  McpToolError,
  McpToolErrorCode,
  McpToolErrorResult,
} from './types';

export const JSON_RPC_ERRORS = {
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
} as const;

export const CHANGE_KEY_PATTERN = '^[A-Z][A-Z0-9_]*-[0-9]+$';
export const CHANGE_KEY_MAX_LENGTH = 50;

export function jsonRpcError(
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcErrorResponse {
  return {
    jsonrpc: '2.0',
    id,
    error: {
      code,
      message,
      ...(data !== undefined ? { data } : {}),
    },
  };
}

export class McpProtocolError extends Error {
  public readonly code: number;
  public readonly data?: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = 'McpProtocolError';
    this.code = code;
    this.data = data;
  }
}

export function buildToolError(
  code: McpToolErrorCode,
  correlationId: string,
  options?: {
    retryAfterSeconds?: number;
  },
): McpToolErrorResult {
  let error: McpToolError;

  switch (code) {
    case 'mcp_disabled':
      error = {
        code: 'mcp_disabled',
        message: 'Disabled by administrator.',
        correlationId,
      };
      break;
    case 'invalid_change_key':
      error = {
        code: 'invalid_change_key',
        message: 'Change key must be an uppercase Jira issue key in the form PROJECT-123.',
        field: 'changeKey',
        expected: CHANGE_KEY_PATTERN,
        correlationId,
      };
      break;
    case 'change_not_found':
      error = {
        code: 'change_not_found',
        message: 'Change not found.',
        correlationId,
      };
      break;
    case 'permission_denied':
      error = {
        code: 'permission_denied',
        message: 'You do not have permission to view this change.',
        correlationId,
      };
      break;
    case 'rate_limited': {
      const retryAfterSeconds = Math.max(1, Math.ceil(options?.retryAfterSeconds ?? 30));
      error = {
        code: 'rate_limited',
        message: `Rate limit exceeded. Retry after ${retryAfterSeconds} seconds.`,
        retryAfterSeconds,
        correlationId,
      };
      break;
    }
    case 'internal_error':
      error = {
        code: 'internal_error',
        message: 'ChangeProof could not complete the request.',
        correlationId,
      };
      break;
  }

  return {
    content: [
      {
        type: 'text',
        text: error.message,
      },
    ],
    isError: true,
    structuredContent: {
      error,
    },
  };
}
