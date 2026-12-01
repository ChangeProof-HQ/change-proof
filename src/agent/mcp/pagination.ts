/**
 * Opaque cursor pagination for MCP impact tools (`C-001` Section 8, `NFR-009`).
 * Fixed page size of 100 rows, ordered by `createdAt` ascending, then `id` ascending.
 */

import { z } from 'zod';
import { JSON_RPC_ERRORS, McpProtocolError } from './errors';
import type { McpPageInfo, McpToolName } from './types';

export const MCP_PAGE_SIZE = 100;

const PageCursorSchema = z
  .object({
    v: z.literal(1),
    tool: z.enum(['get_change_impact', 'get_coverage']),
    changeId: z.string().min(1),
    changeKey: z.string().min(1),
    afterCreatedAt: z.string().min(1),
    afterId: z.string().min(1),
  })
  .strict();

export type PageCursor = z.infer<typeof PageCursorSchema>;

export function compareByCreatedAtAndId(
  a: { createdAt: string; id: string },
  b: { createdAt: string; id: string },
): number {
  if (a.createdAt < b.createdAt) return -1;
  if (a.createdAt > b.createdAt) return 1;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

export function encodePageToken(cursor: PageCursor): string {
  const json = JSON.stringify(cursor);
  return Buffer.from(json, 'utf8').toString('base64url');
}

export function decodePageToken(
  token: string,
  expected: { tool: McpToolName; changeKey?: string; changeId?: string },
): PageCursor {
  if (typeof token !== 'string' || token.trim().length === 0) {
    throw new McpProtocolError(JSON_RPC_ERRORS.INVALID_PARAMS, 'Invalid pageToken.');
  }

  let parsedJson: unknown;
  try {
    const decoded = Buffer.from(token, 'base64url').toString('utf8');
    parsedJson = JSON.parse(decoded);
  } catch {
    throw new McpProtocolError(JSON_RPC_ERRORS.INVALID_PARAMS, 'Unresolvable pageToken.');
  }

  const parsed = PageCursorSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new McpProtocolError(JSON_RPC_ERRORS.INVALID_PARAMS, 'Unresolvable pageToken.');
  }

  const cursor = parsed.data;
  if (cursor.tool !== expected.tool) {
    throw new McpProtocolError(
      JSON_RPC_ERRORS.INVALID_PARAMS,
      'pageToken does not match the requested tool.',
    );
  }
  if (expected.changeKey !== undefined && cursor.changeKey !== expected.changeKey) {
    throw new McpProtocolError(
      JSON_RPC_ERRORS.INVALID_PARAMS,
      'pageToken does not match the requested changeKey.',
    );
  }
  if (expected.changeId !== undefined && cursor.changeId !== expected.changeId) {
    throw new McpProtocolError(
      JSON_RPC_ERRORS.INVALID_PARAMS,
      'pageToken does not match the requested change.',
    );
  }

  return cursor;
}

export function paginateRows<T extends { createdAt: string; id: string }>(
  rows: readonly T[],
  params: {
    tool: McpToolName;
    changeId: string;
    changeKey: string;
    pageToken?: string;
    pageSize?: number;
  },
): { items: T[]; pageInfo: McpPageInfo } {
  const pageSize = params.pageSize ?? MCP_PAGE_SIZE;
  const sorted = [...rows].sort(compareByCreatedAtAndId);

  let remaining = sorted;
  if (params.pageToken !== undefined) {
    const cursor = decodePageToken(params.pageToken, {
      tool: params.tool,
      changeId: params.changeId,
      changeKey: params.changeKey,
    });
    remaining = sorted.filter(
      (row) =>
        compareByCreatedAtAndId(row, {
          createdAt: cursor.afterCreatedAt,
          id: cursor.afterId,
        }) > 0,
    );
  }

  const items = remaining.slice(0, pageSize);
  const hasMore = remaining.length > pageSize;
  const lastItem = items[items.length - 1];

  const nextPageToken =
    hasMore && lastItem
      ? encodePageToken({
          v: 1,
          tool: params.tool,
          changeId: params.changeId,
          changeKey: params.changeKey,
          afterCreatedAt: lastItem.createdAt,
          afterId: lastItem.id,
        })
      : null;

  return {
    items,
    pageInfo: {
      returned: items.length,
      nextPageToken,
    },
  };
}
