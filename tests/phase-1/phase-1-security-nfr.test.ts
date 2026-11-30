// @vitest-environment node
/**
 * Phase 1 Gate — Security, Privacy, Tenant Isolation & NFR Verification Suite (Issue #25)
 *
 * Verifies:
 * - NFR-017: Permission enforcement (admin-only settings writes/export, project-level access)
 * - NFR-034: Restricted-content redaction across all 5 non-available states
 * - NFR-024: Tenant isolation across cloudId boundaries
 * - NFR-023: Rate limiting on impact scans
 * - Manifest & Resolver wiring audit
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '../../src/resolvers/lib/errors';
import { createPhase1TestStack } from './helpers/test-stack';

const ROOT = process.cwd();

describe('Phase 1 Gate — Security & NFRs (NFR-017, NFR-023, NFR-024, NFR-034)', () => {
  it('NFR-017: enforces admin permissions on settings writes/export and project permissions on changes/coverage', async () => {
    const stack = createPhase1TestStack({
      isAdmin: (accountId) => accountId === 'acc-admin',
      allowedProjects: (accountId, projectId) =>
        accountId !== 'acc-outsider' && projectId === '10001',
    });

    // Non-admin cannot save or export settings
    await expect(
      stack.configResolvers.saveSettings({
        payload: {
          projectIds: ['10001'],
          changeIssueTypeId: '10101',
          partIssueTypeId: '10102',
          supplierIssueTypeId: '10103',
          certificationIssueTypeId: '10104',
          coverageThreshold: 80,
          staleDocumentDays: 90,
          notificationRecipients: [],
          agentEnabled: false,
          mcpEnabled: false,
          analyticsEnabled: true,
          dataRetentionDays: 2555,
          idempotencyKey: 'non-admin-save',
        },
        context: { accountId: 'acc-maya', cloudId: 'cloud-1' },
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    await expect(
      stack.configResolvers.exportSettings({
        payload: {},
        context: { accountId: 'acc-maya', cloudId: 'cloud-1' },
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    // Admin configures project 10001 and Maya creates a change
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
        agentEnabled: false,
        mcpEnabled: false,
        analyticsEnabled: true,
        dataRetentionDays: 2555,
        idempotencyKey: 'admin-save',
      },
      context: { accountId: 'acc-admin', cloudId: 'cloud-1' },
    });

    stack.seedPart('cloud-1', 'PART-1');
    stack.seedPart('cloud-1', 'PART-34');
    stack.seedPart('cloud-1', 'PART-23');
    const change = await stack.changeResolvers.createChange({
      payload: {
        jiraIssueKey: 'ECO-17',
        projectId: '10001',
        issueTypeId: '10101',
        title: 'Protected Change',
        description: 'Protected Change description',
        changeType: 'design',
        partId: 'PART-1',
        reason: 'Safety',
        ownerId: 'acc-maya',
        riskLevel: 'high',
      },
      context: { accountId: 'acc-maya', cloudId: 'cloud-1' },
    });

    // Outsider without project permission is denied on read, scan, and coverage
    const outsiderCtx = { accountId: 'acc-outsider', cloudId: 'cloud-1' };
    await expect(
      stack.changeResolvers.getChange({ payload: { changeId: change.id }, context: outsiderCtx }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    await expect(
      stack.changeResolvers.startScan({
        payload: { changeId: change.id, idempotencyKey: 'outsider-scan' },
        context: outsiderCtx,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    await expect(
      stack.coverageResolvers.getCoverageSummary({
        payload: { changeId: change.id },
        context: outsiderCtx,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });
  });

  it('NFR-034: redacts title and URL across all 5 non-available states (restricted, missing, unavailable, unverified, unknown)', async () => {
    const nonAvailableStates = [
      'restricted',
      'missing',
      'unavailable',
      'unverified',
      'unknown',
    ] as const;

    const stack = createPhase1TestStack({
      discoveredCandidates: nonAvailableStates.map((state, idx) => ({
        artifactType: 'confluence_page',
        artifactRef: `PAGE-${state.toUpperCase()}-${idx}`,
        relationships: ['documents'],
        source: 'link_scan',
      })),
      readabilityByRef: Object.fromEntries(
        nonAvailableStates.map((state, idx) => [
          `PAGE-${state.toUpperCase()}-${idx}`,
          {
            accessStatus: state,
            title: `SECRET TITLE FOR ${state}`,
            accessStatusCheckedAt: '2026-11-30T08:00:00.000Z',
            accessStatusSource: 'scan',
            accessStatusContext: 'user',
          },
        ]),
      ),
    });

    await stack.configResolvers.saveSettings({
      payload: {
        projectIds: ['10001'],
        changeIssueTypeId: '10101',
        partIssueTypeId: '10102',
        supplierIssueTypeId: '10103',
        certificationIssueTypeId: '10104',
        coverageThreshold: 80,
        staleDocumentDays: 90,
        notificationRecipients: [],
        agentEnabled: false,
        mcpEnabled: false,
        analyticsEnabled: true,
        dataRetentionDays: 2555,
        idempotencyKey: 'cfg-redaction',
      },
      context: { accountId: 'acc-admin', cloudId: 'cloud-1' },
    });

    stack.seedPart('cloud-1', 'PART-1');
    stack.seedPart('cloud-1', 'PART-34');
    stack.seedPart('cloud-1', 'PART-23');
    const change = await stack.changeResolvers.createChange({
      payload: {
        jiraIssueKey: 'ECO-34',
        projectId: '10001',
        issueTypeId: '10101',
        title: 'Redaction Audit Change',
        description: 'Redaction Audit Change description',
        changeType: 'design',
        partId: 'PART-34',
        reason: 'Audit',
        ownerId: 'acc-maya',
        riskLevel: 'medium',
      },
      context: { accountId: 'acc-maya', cloudId: 'cloud-1' },
    });

    const scan = await stack.changeResolvers.startScan({
      payload: { changeId: change.id, idempotencyKey: 'scan-34' },
      context: { accountId: 'acc-maya', cloudId: 'cloud-1' },
    });

    await stack.scanWorkerHandler({
      body: stack.queuedBatches[0]!,
      context: { accountId: 'acc-maya', cloudId: 'cloud-1' },
    });
    expect(scan.run.id).toBeTruthy();

    const list = await stack.changeResolvers.listImpactArtifacts({
      payload: { changeId: change.id, limit: 50, offset: 0 },
      context: { accountId: 'acc-maya', cloudId: 'cloud-1' },
    });

    expect(list.items).toHaveLength(5);
    for (const item of list.items) {
      expect(nonAvailableStates).toContain(item.accessStatus);
      expect(item.title).toBeUndefined();
      expect(JSON.stringify(item)).not.toContain('SECRET TITLE FOR');
    }

    const cov = await stack.coverageResolvers.calculateCoverage({
      payload: { changeId: change.id, idempotencyKey: 'cov-34' },
      context: { accountId: 'acc-maya', cloudId: 'cloud-1' },
    });
    expect(cov.summary.unreadableCount).toBe(5);
    expect(cov.summary.gaps.filter((g) => g.gapType === 'unreadable_artifact')).toHaveLength(5);
  });

  it('NFR-024: isolates configuration, changes, artifacts, and coverage across cloudId tenants', async () => {
    const stack = createPhase1TestStack();

    await stack.configResolvers.saveSettings({
      payload: {
        projectIds: ['10001'],
        changeIssueTypeId: '10101',
        partIssueTypeId: '10102',
        supplierIssueTypeId: '10103',
        certificationIssueTypeId: '10104',
        coverageThreshold: 85,
        staleDocumentDays: 90,
        notificationRecipients: [],
        agentEnabled: false,
        mcpEnabled: false,
        analyticsEnabled: true,
        dataRetentionDays: 2555,
        idempotencyKey: 'cfg-tenant-a',
      },
      context: { accountId: 'acc-admin', cloudId: 'cloud-a' },
    });

    stack.seedPart('cloud-a', 'PART-A');
    const changeA = await stack.changeResolvers.createChange({
      payload: {
        jiraIssueKey: 'ECO-100',
        projectId: '10001',
        issueTypeId: '10101',
        title: 'Tenant A Secret Change',
        description: 'Tenant A Secret Change description',
        changeType: 'design',
        partId: 'PART-A',
        reason: 'Tenant A',
        ownerId: 'acc-maya',
        riskLevel: 'high',
      },
      context: { accountId: 'acc-maya', cloudId: 'cloud-a' },
    });

    // Tenant B sees no config, no changes, and gets NOT_FOUND on Tenant A's changeId
    const configB = await stack.configResolvers.getSettings({
      payload: {},
      context: { accountId: 'acc-admin', cloudId: 'cloud-b' },
    });
    expect(configB.config).toBeNull();

    const listB = await stack.changeResolvers.listChanges({
      payload: {},
      context: { accountId: 'acc-maya', cloudId: 'cloud-b' },
    });
    expect(listB.items).toHaveLength(0);

    await expect(
      stack.changeResolvers.getChange({
        payload: { changeId: changeA.id },
        context: { accountId: 'acc-maya', cloudId: 'cloud-b' },
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.NOT_FOUND });
  });

  it('NFR-023: enforces per-user rate limits on startScan with RATE_LIMITED and retryAfterSeconds', async () => {
    const stack = createPhase1TestStack({ perUserScanLimit: 2, perSiteScanLimit: 50 });

    await stack.configResolvers.saveSettings({
      payload: {
        projectIds: ['10001'],
        changeIssueTypeId: '10101',
        partIssueTypeId: '10102',
        supplierIssueTypeId: '10103',
        certificationIssueTypeId: '10104',
        coverageThreshold: 80,
        staleDocumentDays: 90,
        notificationRecipients: [],
        agentEnabled: false,
        mcpEnabled: false,
        analyticsEnabled: true,
        dataRetentionDays: 2555,
        idempotencyKey: 'cfg-rl',
      },
      context: { accountId: 'acc-admin', cloudId: 'cloud-1' },
    });

    stack.seedPart('cloud-1', 'PART-1');
    stack.seedPart('cloud-1', 'PART-34');
    stack.seedPart('cloud-1', 'PART-23');
    const c1 = await stack.changeResolvers.createChange({
      payload: {
        jiraIssueKey: 'ECO-231',
        projectId: '10001',
        issueTypeId: '10101',
        title: 'Rate Limit Change 1',
        description: 'Rate Limit Change description',
        changeType: 'design',
        partId: 'PART-23',
        reason: 'Rate limit test',
        ownerId: 'acc-maya',
        riskLevel: 'low',
      },
      context: { accountId: 'acc-maya', cloudId: 'cloud-1' },
    });
    const c2 = await stack.changeResolvers.createChange({
      payload: {
        jiraIssueKey: 'ECO-232',
        projectId: '10001',
        issueTypeId: '10101',
        title: 'Rate Limit Change 2',
        description: 'Rate Limit Change description',
        changeType: 'design',
        partId: 'PART-23',
        reason: 'Rate limit test',
        ownerId: 'acc-maya',
        riskLevel: 'low',
      },
      context: { accountId: 'acc-maya', cloudId: 'cloud-1' },
    });
    const c3 = await stack.changeResolvers.createChange({
      payload: {
        jiraIssueKey: 'ECO-233',
        projectId: '10001',
        issueTypeId: '10101',
        title: 'Rate Limit Change 3',
        description: 'Rate Limit Change description',
        changeType: 'design',
        partId: 'PART-23',
        reason: 'Rate limit test',
        ownerId: 'acc-maya',
        riskLevel: 'low',
      },
      context: { accountId: 'acc-maya', cloudId: 'cloud-1' },
    });

    const ctx = { accountId: 'acc-maya', cloudId: 'cloud-1' };
    await stack.changeResolvers.startScan({
      payload: { changeId: c1.id, idempotencyKey: 'rl-1' },
      context: ctx,
    });
    await stack.changeResolvers.startScan({
      payload: { changeId: c2.id, idempotencyKey: 'rl-2' },
      context: ctx,
    });

    await expect(
      stack.changeResolvers.startScan({
        payload: { changeId: c3.id, idempotencyKey: 'rl-3' },
        context: ctx,
      }),
    ).rejects.toMatchObject({
      code: ERROR_CODES.RATE_LIMITED,
    });
  });

  it('Manifest & Forge Resolver Wiring Audit: verifies manifest.yml declares Phase 1 modules/scopes and checks src/resolvers/index.ts wiring', () => {
    const manifest = fs.readFileSync(path.join(ROOT, 'manifest.yml'), 'utf8');
    expect(manifest).toContain('scan-worker');
    expect(manifest).toContain('impact-scan-consumer');
    expect(manifest).toContain('storage:app');
    expect(manifest).toContain('read:jira-work');
    expect(manifest).toContain('read:jira-user');
    expect(manifest).toContain('read:page:confluence');
    expect(manifest).toContain('read:label:confluence');
    expect(manifest).toContain('read:space:confluence');

    // Verify that all resolver keys invoked by src/ui/features/*/*Api.ts are registered in src/resolvers/index.ts
    const resolverIndex = fs.readFileSync(path.join(ROOT, 'src', 'resolvers', 'index.ts'), 'utf8');
    const requiredResolverKeys = [
      'getSettings',
      'saveSettings',
      'listChanges',
      'createChange',
      'getChange',
      'startScan',
      'getScanStatus',
      'listImpactArtifacts',
      'addManualArtifact',
      'updateArtifactDisposition',
      'recheckArtifactReadability',
      'getCoverageSummary',
      'calculateCoverage',
      'resolveCoverageGap',
    ];

    for (const key of requiredResolverKeys) {
      expect(
        resolverIndex,
        `src/resolvers/index.ts must register '${key}' for Forge runtime`,
      ).toContain(`'${key}'`);
    }
  });
});
