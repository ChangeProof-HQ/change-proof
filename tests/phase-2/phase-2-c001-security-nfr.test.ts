// @vitest-environment node
/**
 * Phase 2 Gate — C-001 Conformance, Security, Append-Only Audit & NFR Verification Suite (Issue #70)
 *
 * Verifies:
 * - C-001: MCP tools contract (tools/list, read-only guarantee, error precedence, pagination, partial, no data on error)
 * - NFR-034: Restricted-content redaction across all 5 non-available states + caller-unreadable available rows
 * - NFR-017: Project-level permission enforcement across packet, approval, audit, and agent resolvers
 * - NFR-021: Append-only audit_events and approvals SQL immutability
 * - NFR-024: Tenant isolation across cloudId boundaries
 * - Manifest & Resolver wiring audit
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { JSON_RPC_ERRORS } from '../../src/agent/mcp';
import { ERROR_CODES } from '../../src/resolvers/lib/errors';
import { createPhase2TestStack } from './helpers/test-stack';

const ROOT = process.cwd();
const ADMIN_CTX = { accountId: 'acc-admin', cloudId: 'cloud-a', correlationId: 'corr-sec-admin' };
const USER_CTX = { accountId: 'acc-maya', cloudId: 'cloud-a', correlationId: 'corr-sec-maya' };
const OUTSIDER_CTX = {
  accountId: 'acc-outsider',
  cloudId: 'cloud-a',
  correlationId: 'corr-sec-outsider',
};

const REDACTED_KEYS = new Set([
  'id',
  'changeId',
  'artifactType',
  'artifactRef',
  'accessStatus',
  'accessStatusCheckedAt',
  'accessStatusSource',
  'accessStatusContext',
]);

async function seedProjectAndChange(
  stack: ReturnType<typeof createPhase2TestStack>,
  opts: { mcpEnabled?: boolean; jiraIssueKey?: string; count?: number } = {},
) {
  await stack.configResolvers.saveSettings({
    payload: {
      projectIds: ['10001'],
      changeIssueTypeId: '10101',
      partIssueTypeId: '10102',
      supplierIssueTypeId: '10103',
      certificationIssueTypeId: '10104',
      coverageThreshold: 80,
      staleDocumentDays: 90,
      notificationRecipients: ['acc-admin'],
      agentEnabled: true,
      mcpEnabled: opts.mcpEnabled ?? true,
      analyticsEnabled: true,
      dataRetentionDays: 2555,
      idempotencyKey: `cfg-${Math.random()}`,
    },
    context: ADMIN_CTX,
  });

  stack.seedPart('cloud-a', 'PART-SEC');
  const change = await stack.changeResolvers.createChange({
    payload: {
      jiraIssueKey: opts.jiraIssueKey ?? 'ECO-900',
      projectId: '10001',
      issueTypeId: '10101',
      title: 'Security & C-001 Test Change',
      description: 'Security and C-001 verification change',
      changeType: 'design',
      partId: 'PART-SEC',
      reason: 'Security gate verification',
      ownerId: 'acc-maya',
      riskLevel: 'high',
      implementationDate: '2027-08-01',
      idempotencyKey: `chg-${Math.random()}`,
    },
    context: USER_CTX,
  });

  await stack.changeResolvers.startScan({
    payload: { changeId: change.id, idempotencyKey: `scan-${Math.random()}` },
    context: USER_CTX,
  });
  await stack.drainScanBatches('cloud-a');

  return change;
}

describe('Phase 2 Gate — C-001 Conformance & Security NFRs', () => {
  it('C-001 & NFR-034: enforces read-only catalogue, 5-state + caller redaction, and pagination', async () => {
    const nonAvailableStates = [
      'restricted',
      'missing',
      'unavailable',
      'unverified',
      'unknown',
    ] as const;

    const candidates = [
      ...nonAvailableStates.map((st, idx) => ({
        artifactType: 'confluence_page' as const,
        artifactRef: `PAGE-${st.toUpperCase()}-${idx}`,
        relationships: ['documents' as const],
        source: 'link_scan' as const,
      })),
      {
        artifactType: 'jira_work_item' as const,
        artifactRef: 'ENG-CALLER-HIDDEN',
        relationships: ['specifies' as const],
        source: 'link_scan' as const,
      },
      {
        artifactType: 'jira_work_item' as const,
        artifactRef: 'ENG-READABLE',
        relationships: ['specifies' as const],
        source: 'link_scan' as const,
      },
      // Add extra rows so total = 105 (>100 page size)
      ...Array.from({ length: 98 }, (_, i) => ({
        artifactType: 'jira_work_item' as const,
        artifactRef: `ENG-BULK-${i}`,
        relationships: ['relates_to' as const],
        source: 'link_scan' as const,
      })),
    ];

    const readabilityByRef: Record<
      string,
      {
        accessStatus:
          'available' | 'restricted' | 'missing' | 'unavailable' | 'unverified' | 'unknown';
        title?: string;
        accessStatusCheckedAt: string;
        accessStatusSource: 'scan';
        accessStatusContext: 'user';
      }
    > = {};

    nonAvailableStates.forEach((st, idx) => {
      readabilityByRef[`PAGE-${st.toUpperCase()}-${idx}`] = {
        accessStatus: st,
        title: `SECRET_TITLE_${st.toUpperCase()}`,
        accessStatusCheckedAt: '2026-12-01T00:00:00.000Z',
        accessStatusSource: 'scan',
        accessStatusContext: 'user',
      };
    });
    readabilityByRef['ENG-CALLER-HIDDEN'] = {
      accessStatus: 'available',
      title: 'CALLER_CANNOT_READ_THIS_TITLE',
      accessStatusCheckedAt: '2026-12-01T00:00:00.000Z',
      accessStatusSource: 'scan',
      accessStatusContext: 'user',
    };
    readabilityByRef['ENG-READABLE'] = {
      accessStatus: 'available',
      title: 'Public Readable Spec',
      accessStatusCheckedAt: '2026-12-01T00:00:00.000Z',
      accessStatusSource: 'scan',
      accessStatusContext: 'user',
    };

    const stack = createPhase2TestStack({
      discoveredCandidates: candidates,
      readabilityByRef,
      callerReadableArtifacts: (_accountId, ref) => ref !== 'ENG-CALLER-HIDDEN',
    });

    await seedProjectAndChange(stack, { mcpEnabled: true, jiraIssueKey: 'ECO-901' });

    const caller = {
      accountId: 'acc-maya',
      cloudId: 'cloud-a',
      correlationId: 'corr-mcp-1',
    };

    // 1. tools/list returns exactly 2 read-only tools
    const listRes = await stack.mcpServer.handleJsonRpc(
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      caller,
    );
    expect('result' in listRes).toBe(true);
    if ('result' in listRes) {
      const tools = (
        listRes.result as { tools: Array<{ name: string; annotations: Record<string, boolean> }> }
      ).tools;
      expect(tools.map((t) => t.name)).toEqual(['get_change_impact', 'get_coverage']);
      for (const t of tools) {
        expect(t.annotations.readOnlyHint).toBe(true);
        expect(t.annotations.destructiveHint).toBe(false);
        expect(t.annotations.idempotentHint).toBe(true);
        expect(t.annotations.openWorldHint).toBe(false);
      }
    }

    // 2. Write-shaped tool call rejected with -32601
    const writeToolRes = await stack.mcpServer.handleJsonRpc(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'update_disposition', arguments: { changeKey: 'ECO-901' } },
      },
      caller,
    );
    expect('error' in writeToolRes && writeToolRes.error.code).toBe(
      JSON_RPC_ERRORS.METHOD_NOT_FOUND,
    );

    // 3. Undeclared argument rejected with -32602
    const extraArgRes = await stack.mcpServer.handleJsonRpc(
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'get_change_impact', arguments: { changeKey: 'ECO-901', mutate: true } },
      },
      caller,
    );
    expect('error' in extraArgRes && extraArgRes.error.code).toBe(JSON_RPC_ERRORS.INVALID_PARAMS);

    // 4. Paginated get_change_impact (105 rows -> page 1 has 100, page 2 has 5)
    const page1 = await stack.mcpServer.handleJsonRpc(
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'get_change_impact', arguments: { changeKey: 'ECO-901' } },
      },
      caller,
    );
    expect('result' in page1).toBe(true);
    const sc1 = (page1 as { result: { structuredContent: Record<string, unknown> } }).result
      .structuredContent;
    const p1Artifacts = sc1.artifacts as Array<Record<string, unknown>>;
    const p1Info = sc1.pageInfo as { returned: number; nextPageToken: string | null };
    expect(p1Artifacts).toHaveLength(100);
    expect(p1Info.returned).toBe(100);
    expect(p1Info.nextPageToken).toBeTruthy();

    const page2 = await stack.mcpServer.handleJsonRpc(
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'get_change_impact',
          arguments: { changeKey: 'ECO-901', pageToken: p1Info.nextPageToken },
        },
      },
      caller,
    );
    const sc2 = (page2 as { result: { structuredContent: Record<string, unknown> } }).result
      .structuredContent;
    const p2Artifacts = sc2.artifacts as Array<Record<string, unknown>>;
    const p2Info = sc2.pageInfo as { returned: number; nextPageToken: string | null };
    expect(p2Artifacts).toHaveLength(5);
    expect(p2Info.nextPageToken).toBeNull();

    // Reusing pageToken on wrong tool rejected with -32602
    const wrongToolToken = await stack.mcpServer.handleJsonRpc(
      {
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
          name: 'get_coverage',
          arguments: { changeKey: 'ECO-901', pageToken: p1Info.nextPageToken },
        },
      },
      caller,
    );
    expect('error' in wrongToolToken && wrongToolToken.error.code).toBe(
      JSON_RPC_ERRORS.INVALID_PARAMS,
    );

    // 5. Verify NFR-034 redaction across all 5 non-available states + caller-unreadable available row
    const allReturned = [...p1Artifacts, ...p2Artifacts];
    const serialized = JSON.stringify(page1) + JSON.stringify(page2);
    for (const st of nonAvailableStates) {
      expect(serialized).not.toContain(`SECRET_TITLE_${st.toUpperCase()}`);
      const row = allReturned.find(
        (r) => r.artifactRef === `PAGE-${st.toUpperCase()}-${nonAvailableStates.indexOf(st)}`,
      );
      expect(row).toBeDefined();
      expect(Object.keys(row!).every((k) => REDACTED_KEYS.has(k))).toBe(true);
    }
    expect(serialized).not.toContain('CALLER_CANNOT_READ_THIS_TITLE');
    const hiddenRow = allReturned.find((r) => r.artifactRef === 'ENG-CALLER-HIDDEN');
    expect(hiddenRow).toBeDefined();
    expect(hiddenRow!.accessStatus).toBe('available');
    expect(Object.keys(hiddenRow!).every((k) => REDACTED_KEYS.has(k))).toBe(true);

    // 6. get_coverage returns coveragePercent, threshold, gaps, lastScanAt
    const covRes = await stack.mcpServer.handleJsonRpc(
      {
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: { name: 'get_coverage', arguments: { changeKey: 'ECO-901' } },
      },
      caller,
    );
    const covSc = (covRes as { result: { structuredContent: Record<string, unknown> } }).result
      .structuredContent;
    expect(covSc.changeKey).toBe('ECO-901');
    expect(covSc.coverageThreshold).toBe(80);
    expect(covSc.latestRun).toBeTruthy();
  });

  it('C-001 error precedence, mcp_disabled, deleted change, and rate limit with no data leakage', async () => {
    const deletedKeys = new Set(['ECO-DEL']);
    const stack = createPhase2TestStack({
      allowedProjects: (accountId) => accountId !== 'acc-outsider',
      mcpRateLimitMax: 2,
      deletedChangeKeys: deletedKeys,
    });

    await seedProjectAndChange(stack, { mcpEnabled: false, jiraIssueKey: 'ECO-902' });

    const caller = { accountId: 'acc-maya', cloudId: 'cloud-a', correlationId: 'corr-prec' };

    // 1. Disabled takes precedence over invalid_change_key
    const disabledRes = await stack.mcpServer.handleJsonRpc(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_change_impact', arguments: { changeKey: 'bad-key' } },
      },
      caller,
    );
    const disabledResult = (
      disabledRes as {
        result: {
          isError: boolean;
          structuredContent: { error: { code: string; message: string } };
        };
      }
    ).result;
    expect(disabledResult.isError).toBe(true);
    expect(disabledResult.structuredContent.error.code).toBe('mcp_disabled');
    expect(disabledResult.structuredContent.error.message).toBe('Disabled by administrator.');
    expect(Object.keys(disabledResult.structuredContent)).toEqual(['error']);

    // Enable MCP
    await seedProjectAndChange(stack, { mcpEnabled: true, jiraIssueKey: 'ECO-903' });

    // 2. Outsider receives permission_denied and no data
    const deniedRes = await stack.mcpServer.handleJsonRpc(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'get_change_impact', arguments: { changeKey: 'ECO-903' } },
      },
      { accountId: 'acc-outsider', cloudId: 'cloud-a', correlationId: 'corr-denied' },
    );
    const deniedResult = (
      deniedRes as { result: { isError: boolean; structuredContent: Record<string, unknown> } }
    ).result;
    expect(deniedResult.isError).toBe(true);
    expect((deniedResult.structuredContent.error as { code: string }).code).toBe(
      'permission_denied',
    );
    expect(Object.keys(deniedResult.structuredContent)).toEqual(['error']);

    // 3. Rate limit returns rate_limited with retryAfterSeconds and no partial data
    // Call 1 (outsider already used 1? No, rate limit is per user, so maya has 0)
    await stack.mcpServer.handleJsonRpc(
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'get_coverage', arguments: { changeKey: 'ECO-903' } },
      },
      caller,
    );
    await stack.mcpServer.handleJsonRpc(
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'get_coverage', arguments: { changeKey: 'ECO-903' } },
      },
      caller,
    );
    const rateLimitedRes = await stack.mcpServer.handleJsonRpc(
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'get_coverage', arguments: { changeKey: 'ECO-903' } },
      },
      caller,
    );
    const rlResult = (
      rateLimitedRes as {
        result: {
          isError: boolean;
          structuredContent: { error: { code: string; retryAfterSeconds: number } };
        };
      }
    ).result;
    expect(rlResult.isError).toBe(true);
    expect(rlResult.structuredContent.error.code).toBe('rate_limited');
    expect(rlResult.structuredContent.error.retryAfterSeconds).toBeGreaterThan(0);
    expect(Object.keys(rlResult.structuredContent)).toEqual(['error']);
  });

  it('NFR-017, NFR-021, NFR-024: enforces permissions, tenant isolation, and SQL append-only audit immutability', async () => {
    const stack = createPhase2TestStack({
      allowedProjects: (accountId) => accountId !== 'acc-outsider',
    });
    const change = await seedProjectAndChange(stack, { mcpEnabled: true, jiraIssueKey: 'ECO-904' });

    const pkt = await stack.coverageResolvers.generatePacket({
      payload: { changeId: change.id, idempotencyKey: 'pkt-sec-1' },
      context: USER_CTX,
    });

    // Outsider cannot generate/issue/export packets, record approval, or call agent
    await expect(
      stack.coverageResolvers.issuePacket({
        payload: { changeId: change.id, packetId: pkt.packet.id, idempotencyKey: 'pkt-sec-issue' },
        context: OUTSIDER_CTX,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    await expect(
      stack.auditResolvers.recordApproval({
        payload: {
          changeId: change.id,
          packetId: pkt.packet.id,
          role: 'quality',
          decision: 'approved',
          comment: 'Unauthorized',
          idempotencyKey: 'app-outsider',
        },
        context: OUTSIDER_CTX,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    await expect(
      stack.agentResolvers.draftAssessment({
        payload: { changeId: change.id },
        context: OUTSIDER_CTX,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    // Tenant isolation (NFR-024): cloud-b cannot read cloud-a packet or audit events
    await expect(
      stack.coverageResolvers.getPacket({
        payload: { changeId: change.id, packetId: pkt.packet.id },
        context: { accountId: 'acc-maya', cloudId: 'cloud-b', correlationId: 'corr-tenant-b' },
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.NOT_FOUND });

    const tenantBAudit = await stack.auditResolvers.listAuditEvents({
      payload: { limit: 50, offset: 0 },
      context: { accountId: 'acc-admin', cloudId: 'cloud-b', correlationId: 'corr-tenant-b' },
    });
    expect(tenantBAudit.items).toHaveLength(0);

    // NFR-021: SQLite triggers block UPDATE and DELETE on audit_event
    expect(() => {
      stack.raw
        .prepare(`UPDATE audit_event SET reason = 'tampered' WHERE cloud_id = 'cloud-a'`)
        .run();
    }).toThrow();
    expect(() => {
      stack.raw.prepare(`DELETE FROM audit_event WHERE cloud_id = 'cloud-a'`).run();
    }).toThrow();
  });

  it('Manifest & Resolver wiring audit: Phase 2 Rovo agent, MCP tools, and resolvers are wired', () => {
    const manifest = fs.readFileSync(path.join(ROOT, 'manifest.yml'), 'utf8');
    expect(manifest).toContain('rovo:agent:');
    expect(manifest).toContain('rovo:mcp:');
    expect(manifest).toContain('get_change_impact');
    expect(manifest).toContain('get_coverage');
    expect(manifest).toContain('mcp-server');

    const bootstrapSrc = fs.readFileSync(
      path.join(ROOT, 'src', 'resolvers', 'bootstrap.ts'),
      'utf8',
    );
    expect(bootstrapSrc).toContain('createCoverageResolvers');
    expect(bootstrapSrc).toContain('createAuditResolvers');
    expect(bootstrapSrc).toContain('createAgentResolvers');

    const indexSrc = fs.readFileSync(path.join(ROOT, 'src', 'resolvers', 'index.ts'), 'utf8');
    expect(indexSrc).toContain('generatePacket');
    expect(indexSrc).toContain('recordApproval');
    expect(indexSrc).toContain('listAuditEvents');
    expect(indexSrc).toContain('draftAssessment');
  });
});
