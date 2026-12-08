// @vitest-environment node
/**
 * Unit and contract conformance tests for ChangeProof MCP impact tools (`C-001`, `FEAT-007`, `NFR-034`).
 */

import { describe, expect, it, vi } from 'vitest';
import type {
  AccessStatus,
  ChangeRecord,
  CoverageRun,
  ImpactArtifact,
  RateLimitStorePort,
} from '../../services/change-impact';
import type { CoverageGap } from '../../services/coverage-packet';
import {
  CHANGE_KEY_PATTERN,
  createMcpServer,
  JSON_RPC_ERRORS,
  MCP_TOOL_DEFINITIONS,
  type McpAccessPort,
  type McpReadPort,
} from './index';

function makeChange(overrides: Partial<ChangeRecord> = {}): ChangeRecord {
  return {
    id: 'chg-1',
    jiraIssueKey: 'ENG-101',
    projectId: 'ENG',
    title: 'Update PCB thickness',
    description: 'Increase copper weight on main board',
    changeType: 'design',
    partId: 'PRT-100',
    reason: 'Thermal reliability',
    disposition: 'pending',
    status: 'assessing',
    ownerId: 'acc-owner',
    createdBy: 'acc-creator',
    riskLevel: 'high',
    coveragePercent: 75,
    coverageStatus: 'incomplete',
    lastScanAt: '2026-01-10T12:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-10T12:00:00.000Z',
    ...overrides,
  };
}

function makeArtifact(overrides: Partial<ImpactArtifact> = {}): ImpactArtifact {
  return {
    id: 'art-1',
    changeId: 'chg-1',
    artifactType: 'confluence_page',
    artifactRef: '123456',
    title: 'Confidential Thermal Spec',
    relationships: ['documents'],
    accessStatus: 'available',
    accessStatusCheckedAt: '2026-01-10T11:55:00.000Z',
    accessStatusSource: 'scan',
    accessStatusContext: 'user',
    disposition: 'affected',
    severity: 'high',
    ownerId: 'acc-art-owner',
    requiredAction: 'Update thermal section',
    evidenceUrl: 'https://example.atlassian.net/wiki/spaces/ENG/pages/123456',
    rationale: 'Thermal limits affected',
    decidedBy: 'acc-reviewer',
    decidedAt: '2026-01-10T12:00:00.000Z',
    lastVerifiedAt: '2026-01-10T12:00:00.000Z',
    source: 'graph_scan',
    createdAt: '2026-01-10T10:00:00.000Z',
    updatedAt: '2026-01-10T12:00:00.000Z',
    ...overrides,
  };
}

function makeRun(overrides: Partial<CoverageRun> = {}): CoverageRun {
  return {
    id: 'run-1',
    changeId: 'chg-1',
    status: 'complete',
    startedAt: '2026-01-10T11:50:00.000Z',
    completedAt: '2026-01-10T12:00:00.000Z',
    scannerVersion: '1.0.0',
    artifactCount: 4,
    decidedCount: 3,
    gapCount: 1,
    coveragePercent: 75,
    triggeredBy: 'acc-caller',
    createdAt: '2026-01-10T11:50:00.000Z',
    ...overrides,
  };
}

function makeGap(overrides: Partial<CoverageGap> = {}): CoverageGap {
  return {
    id: 'gap-1',
    runId: 'run-1',
    changeId: 'chg-1',
    gapType: 'missing_disposition',
    artifactRef: 'ENG-202',
    description: 'Artifact ENG-202 has no disposition.',
    severity: 'high',
    status: 'open',
    createdAt: '2026-01-10T12:00:00.000Z',
    ...overrides,
  };
}

function createTestHarness(options?: {
  mcpEnabled?: boolean;
  configMissing?: boolean;
  coverageThreshold?: number;
  change?: ChangeRecord | null;
  artifacts?: ImpactArtifact[];
  latestRun?: CoverageRun | null;
  gaps?: CoverageGap[];
  partialReasons?: string[];
  changeAccess?: 'readable' | 'not_found' | 'forbidden';
  unreadableArtifactIds?: Set<string>;
  rateLimitAllowed?: boolean;
  retryAfterSeconds?: number;
}) {
  const change = options?.change === undefined ? makeChange() : options.change;
  const unreadableIds = options?.unreadableArtifactIds ?? new Set<string>();

  const readPort: McpReadPort = {
    getConfig: vi.fn(async () => {
      if (options?.configMissing) return null;
      return {
        mcpEnabled: options?.mcpEnabled ?? true,
        coverageThreshold: options?.coverageThreshold ?? 80,
      };
    }),
    findChangeByIssueKey: vi.fn(async (_ctx, key) => {
      if (!change || change.jiraIssueKey !== key) return null;
      return change;
    }),
    listAllArtifacts: vi.fn(async () => options?.artifacts ?? []),
    getLatestCoverageRun: vi.fn(async () =>
      options?.latestRun === undefined ? makeRun() : options.latestRun,
    ),
    listAllOpenGaps: vi.fn(async () => options?.gaps ?? []),
    getPartialReasons: vi.fn(async () => options?.partialReasons ?? []),
  };

  const accessPort: McpAccessPort = {
    checkChangeAccess: vi.fn(async () => options?.changeAccess ?? 'readable'),
    canReadArtifact: vi.fn(async (_ctx, artifact) => !unreadableIds.has(artifact.id)),
  };

  const rateLimiter: RateLimitStorePort = {
    consume: vi.fn(async () => ({
      allowed: options?.rateLimitAllowed ?? true,
      retryAfterSeconds: options?.retryAfterSeconds ?? 30,
    })),
  };

  const analyticsEvents: string[] = [];
  const analytics = {
    async emit(input: unknown) {
      const parsed = input as { event: { name: string } };
      analyticsEvents.push(parsed.event.name);
      return { ok: true as const, value: { accepted: true } };
    },
  };
  const server = createMcpServer({ readPort, accessPort, rateLimiter, analytics });
  const caller = { cloudId: 'cloud-1', accountId: 'acc-caller', correlationId: 'corr-1' };

  return { server, caller, readPort, accessPort, rateLimiter, analyticsEvents };
}

describe('MCP Impact Tools (C-001, FEAT-007)', () => {
  describe('Transport & Discovery', () => {
    it('negotiates initialize and lists both read-only tools with C-001 annotations', async () => {
      const { server, caller } = createTestHarness();

      const initRes = await server.handleJsonRpc(
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2025-03-26' },
        },
        caller,
      );
      expect(initRes).toEqual({
        jsonrpc: '2.0',
        id: 1,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: 'changeproof-mcp', version: '1.0.0' },
        },
      });

      const notifRes = await server.handleJsonRpc(
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        caller,
      );
      expect(notifRes).toBeNull();

      const listRes = await server.handleJsonRpc(
        { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        caller,
      );
      expect(listRes).toMatchObject({
        jsonrpc: '2.0',
        id: 2,
        result: { tools: MCP_TOOL_DEFINITIONS },
      });

      for (const tool of MCP_TOOL_DEFINITIONS) {
        expect(tool.annotations).toEqual({
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        });
        expect(tool.inputSchema.additionalProperties).toBe(false);
      }
    });

    it('refuses unauthenticated connections before tool discovery', async () => {
      const { server } = createTestHarness();
      const res = await server.handleJsonRpc(
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        { cloudId: '', accountId: '' },
      );
      expect(res).toMatchObject({
        jsonrpc: '2.0',
        id: 1,
        error: { code: JSON_RPC_ERRORS.INVALID_REQUEST },
      });
    });

    it('rejects write-shaped tool names with -32601 and undeclared arguments with -32602', async () => {
      const { server, caller, readPort } = createTestHarness();

      const writeRes = await server.handleJsonRpc(
        {
          jsonrpc: '2.0',
          id: 10,
          method: 'tools/call',
          params: { name: 'update_artifact_disposition', arguments: { changeKey: 'ENG-101' } },
        },
        caller,
      );
      expect(writeRes).toMatchObject({
        jsonrpc: '2.0',
        id: 10,
        error: { code: JSON_RPC_ERRORS.METHOD_NOT_FOUND },
      });
      expect((writeRes as { error: { message: string } }).error.message).toContain('read-only');

      const extraArgRes = await server.handleJsonRpc(
        {
          jsonrpc: '2.0',
          id: 11,
          method: 'tools/call',
          params: {
            name: 'get_change_impact',
            arguments: { changeKey: 'ENG-101', disposition: 'approved' },
          },
        },
        caller,
      );
      expect(extraArgRes).toMatchObject({
        jsonrpc: '2.0',
        id: 11,
        error: { code: JSON_RPC_ERRORS.INVALID_PARAMS },
      });
      expect(readPort.findChangeByIssueKey).not.toHaveBeenCalled();
    });
  });

  describe('get_change_impact & NFR-034 Redaction', () => {
    it('emits mcp_tool_invoked for a tool result', async () => {
      const { server, caller, analyticsEvents } = createTestHarness();
      const res = await server.handleJsonRpc(
        {
          jsonrpc: '2.0',
          id: 77,
          method: 'tools/call',
          params: { name: 'get_change_impact', arguments: { changeKey: 'ENG-101' } },
        },
        caller,
      );
      expect('result' in (res ?? {})).toBe(true);
      expect(analyticsEvents).toEqual(['mcp_tool_invoked']);
    });

    it('returns change summary, available rows in full, and strictly redacts all non-available rows', async () => {
      const nonAvailableStatuses: AccessStatus[] = [
        'restricted',
        'missing',
        'unavailable',
        'unverified',
        'unknown',
      ];
      const artifacts: ImpactArtifact[] = [
        makeArtifact({ id: 'art-avail', accessStatus: 'available', title: 'Public Design Doc' }),
        makeArtifact({
          id: 'art-caller-denied',
          accessStatus: 'available',
          artifactRef: '999999',
          title: 'Secret Page Caller Cannot Read',
        }),
        ...nonAvailableStatuses.map((status, idx) =>
          makeArtifact({
            id: `art-${status}`,
            artifactRef: `REF-${idx}`,
            accessStatus: status,
            title: `Hidden Title ${status}`,
            createdAt: `2026-01-10T10:0${idx + 1}:00.000Z`,
          }),
        ),
      ];

      const { server, caller } = createTestHarness({
        artifacts,
        unreadableArtifactIds: new Set(['art-caller-denied']),
      });

      const res = await server.handleJsonRpc(
        {
          jsonrpc: '2.0',
          id: 20,
          method: 'tools/call',
          params: { name: 'get_change_impact', arguments: { changeKey: 'ENG-101' } },
        },
        caller,
      );

      const result = (
        res as {
          result: { content: Array<{ text: string }>; structuredContent: Record<string, unknown> };
        }
      ).result;
      const sc = result.structuredContent;
      const rows = sc.artifacts as Array<Record<string, unknown>>;

      expect(rows).toHaveLength(7);
      // Available & caller-readable row has full properties
      expect(rows[0]).toMatchObject({
        id: 'art-avail',
        title: 'Public Design Doc',
        disposition: 'affected',
      });

      // Caller-denied row keeps accessStatus='available' but has exact 8-field redacted shape
      const deniedRow = rows.find((r) => r.id === 'art-caller-denied')!;
      expect(deniedRow.accessStatus).toBe('available');
      expect(Object.keys(deniedRow).sort()).toEqual([
        'accessStatus',
        'accessStatusCheckedAt',
        'accessStatusContext',
        'accessStatusSource',
        'artifactRef',
        'artifactType',
        'changeId',
        'id',
      ]);

      // Every non-available status is redacted to the exact 8 fields
      for (const status of nonAvailableStatuses) {
        const row = rows.find((r) => r.id === `art-${status}`)!;
        expect(Object.keys(row).sort()).toEqual([
          'accessStatus',
          'accessStatusCheckedAt',
          'accessStatusContext',
          'accessStatusSource',
          'artifactRef',
          'artifactType',
          'changeId',
          'id',
        ]);
        expect(row.title).toBeUndefined();
        expect(row.relationships).toBeUndefined();
        expect(row.disposition).toBeUndefined();
      }

      // Summary text never leaks withheld titles
      expect(result.content[0]?.text).not.toContain('Secret Page');
      expect(result.content[0]?.text).not.toContain('Hidden Title');
    });

    it('paginates > 100 artifacts with opaque cursor and rejects mismatched tokens', async () => {
      const artifacts = Array.from({ length: 125 }, (_, i) =>
        makeArtifact({
          id: `art-${String(i + 1).padStart(3, '0')}`,
          artifactRef: `ENG-${i + 200}`,
          createdAt: `2026-01-10T10:00:${String(i % 60).padStart(2, '0')}.${String(i).padStart(3, '0')}Z`,
        }),
      );

      const { server, caller } = createTestHarness({ artifacts });

      const page1Res = await server.handleJsonRpc(
        {
          jsonrpc: '2.0',
          id: 30,
          method: 'tools/call',
          params: { name: 'get_change_impact', arguments: { changeKey: 'ENG-101' } },
        },
        caller,
      );
      const p1 = (
        page1Res as {
          result: {
            structuredContent: {
              artifacts: ImpactArtifact[];
              pageInfo: { returned: number; nextPageToken: string | null };
            };
          };
        }
      ).result.structuredContent;
      expect(p1.artifacts).toHaveLength(100);
      expect(p1.pageInfo.returned).toBe(100);
      expect(p1.pageInfo.nextPageToken).toBeTruthy();

      // Reusing token on wrong tool fails with -32602
      const wrongToolRes = await server.handleJsonRpc(
        {
          jsonrpc: '2.0',
          id: 31,
          method: 'tools/call',
          params: {
            name: 'get_coverage',
            arguments: { changeKey: 'ENG-101', pageToken: p1.pageInfo.nextPageToken },
          },
        },
        caller,
      );
      expect(wrongToolRes).toMatchObject({
        error: { code: JSON_RPC_ERRORS.INVALID_PARAMS },
      });

      // Fetching page 2 returns remaining 25 rows and null nextPageToken
      const page2Res = await server.handleJsonRpc(
        {
          jsonrpc: '2.0',
          id: 32,
          method: 'tools/call',
          params: {
            name: 'get_change_impact',
            arguments: { changeKey: 'ENG-101', pageToken: p1.pageInfo.nextPageToken },
          },
        },
        caller,
      );
      const p2 = (
        page2Res as {
          result: {
            structuredContent: {
              artifacts: ImpactArtifact[];
              pageInfo: { returned: number; nextPageToken: string | null };
            };
          };
        }
      ).result.structuredContent;
      expect(p2.artifacts).toHaveLength(25);
      expect(p2.pageInfo).toEqual({ returned: 25, nextPageToken: null });
    });
  });

  describe('get_coverage', () => {
    it('returns coverage statement, latestRun, open gaps only, and partial flag when run is partial', async () => {
      const gaps: CoverageGap[] = [
        makeGap({ id: 'gap-open-1', status: 'open', artifactRef: 'ENG-202' }),
        makeGap({ id: 'gap-resolved', status: 'resolved', artifactRef: 'ENG-203' }),
        makeGap({ id: 'gap-open-2', status: 'open', artifactRef: undefined }),
      ];

      const { server, caller } = createTestHarness({
        gaps,
        latestRun: makeRun({ status: 'partial' }),
        partialReasons: ['Teamwork Graph scope missing'],
      });

      const res = await server.handleJsonRpc(
        {
          jsonrpc: '2.0',
          id: 40,
          method: 'tools/call',
          params: { name: 'get_coverage', arguments: { changeKey: 'ENG-101' } },
        },
        caller,
      );
      const sc = (res as { result: { structuredContent: Record<string, unknown> } }).result
        .structuredContent;

      expect(sc.changeId).toBe('chg-1');
      expect(sc.changeKey).toBe('ENG-101');
      expect(sc.coveragePercent).toBe(75);
      expect(sc.coverageThreshold).toBe(80);
      expect(sc.coverageStatus).toBe('incomplete');
      expect(sc.partial).toBe(true);
      expect(sc.partialReason).toBe('Teamwork Graph scope missing');
      expect(sc.gaps).toHaveLength(2);
      expect(sc.citations).toEqual([{ id: 'gap-open-1', ref: 'ENG-202' }]);
    });

    it('omits coveragePercent and lastScanAt when change has not_started and no run', async () => {
      const { server, caller } = createTestHarness({
        change: makeChange({
          coverageStatus: 'not_started',
          coveragePercent: undefined,
          lastScanAt: undefined,
        }),
        latestRun: null,
        gaps: [],
      });

      const res = await server.handleJsonRpc(
        {
          jsonrpc: '2.0',
          id: 41,
          method: 'tools/call',
          params: { name: 'get_coverage', arguments: { changeKey: 'ENG-101' } },
        },
        caller,
      );
      const sc = (res as { result: { structuredContent: Record<string, unknown> } }).result
        .structuredContent;

      expect(sc.coverageStatus).toBe('not_started');
      expect(sc.latestRun).toBeNull();
      expect(sc.gaps).toEqual([]);
      expect('coveragePercent' in sc).toBe(false);
      expect('lastScanAt' in sc).toBe(false);
    });
  });

  describe('Error Precedence, Rate Limits & Permissions (C-001 Section 10)', () => {
    it('returns Disabled by administrator. when mcpEnabled is false, even with invalid changeKey', async () => {
      const { server, caller } = createTestHarness({ mcpEnabled: false });

      const res = await server.handleJsonRpc(
        {
          jsonrpc: '2.0',
          id: 50,
          method: 'tools/call',
          params: { name: 'get_change_impact', arguments: { changeKey: 'not-a-key' } },
        },
        caller,
      );

      expect(res).toMatchObject({
        jsonrpc: '2.0',
        id: 50,
        result: {
          isError: true,
          content: [{ type: 'text', text: 'Disabled by administrator.' }],
          structuredContent: {
            error: {
              code: 'mcp_disabled',
              message: 'Disabled by administrator.',
              correlationId: 'corr-1',
            },
          },
        },
      });
    });

    it('returns invalid_change_key with field and expected pattern', async () => {
      const { server, caller } = createTestHarness();

      const res = await server.handleJsonRpc(
        {
          jsonrpc: '2.0',
          id: 51,
          method: 'tools/call',
          params: { name: 'get_coverage', arguments: { changeKey: 'eng-101' } },
        },
        caller,
      );

      expect(res).toMatchObject({
        result: {
          isError: true,
          structuredContent: {
            error: {
              code: 'invalid_change_key',
              field: 'changeKey',
              expected: CHANGE_KEY_PATTERN,
            },
          },
        },
      });
    });

    it('returns rate_limited with retryAfterSeconds and no partial data', async () => {
      const { server, caller } = createTestHarness({
        rateLimitAllowed: false,
        retryAfterSeconds: 45,
      });

      const res = await server.handleJsonRpc(
        {
          jsonrpc: '2.0',
          id: 52,
          method: 'tools/call',
          params: { name: 'get_change_impact', arguments: { changeKey: 'ENG-101' } },
        },
        caller,
      );

      const result = (
        res as { result: { isError: boolean; structuredContent: Record<string, unknown> } }
      ).result;
      expect(result.isError).toBe(true);
      expect(Object.keys(result.structuredContent)).toEqual(['error']);
      expect(result.structuredContent.error).toMatchObject({
        code: 'rate_limited',
        retryAfterSeconds: 45,
      });
    });

    it('returns permission_denied with no data when caller cannot read the Jira issue', async () => {
      const { server, caller } = createTestHarness({ changeAccess: 'forbidden' });

      const res = await server.handleJsonRpc(
        {
          jsonrpc: '2.0',
          id: 53,
          method: 'tools/call',
          params: { name: 'get_change_impact', arguments: { changeKey: 'ENG-101' } },
        },
        caller,
      );

      const result = (
        res as { result: { isError: boolean; structuredContent: Record<string, unknown> } }
      ).result;
      expect(result.isError).toBe(true);
      expect(Object.keys(result.structuredContent)).toEqual(['error']);
      expect(result.structuredContent.error).toMatchObject({
        code: 'permission_denied',
        message: 'You do not have permission to view this change.',
      });
    });

    it('returns change_not_found with no stale data when Jira issue was deleted', async () => {
      const { server, caller } = createTestHarness({ changeAccess: 'not_found' });

      const res = await server.handleJsonRpc(
        {
          jsonrpc: '2.0',
          id: 54,
          method: 'tools/call',
          params: { name: 'get_coverage', arguments: { changeKey: 'ENG-101' } },
        },
        caller,
      );

      const result = (
        res as { result: { isError: boolean; structuredContent: Record<string, unknown> } }
      ).result;
      expect(result.isError).toBe(true);
      expect(Object.keys(result.structuredContent)).toEqual(['error']);
      expect(result.structuredContent.error).toMatchObject({
        code: 'change_not_found',
        message: 'Change not found.',
      });
    });
  });
});
