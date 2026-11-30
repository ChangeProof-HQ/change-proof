// @vitest-environment node
/**
 * Phase 1 Gate — End-to-End Backend & Service Integration Suite (Issue #25)
 *
 * Verifies the full Phase 1 workflow against real Forge SQL schema migrations:
 * configure project -> create change -> run scan -> disposition artifacts ->
 * calculate coverage -> resolve/accept gaps -> complete coverage.
 *
 * Specs: FEAT-001, FEAT-002, FEAT-003, FEAT-008
 */
import { describe, expect, it } from 'vitest';
import { createPhase1TestStack } from './helpers/test-stack';

const ADMIN_CTX = {
  accountId: 'acc-admin',
  cloudId: 'cloud-pilot-1',
  correlationId: 'corr-p1-admin',
};

const MAYA_CTX = {
  accountId: 'acc-maya',
  cloudId: 'cloud-pilot-1',
  correlationId: 'corr-p1-maya',
};

describe('Phase 1 Gate — End-to-End Integration (FEAT-001, FEAT-002, FEAT-003, FEAT-008)', () => {
  it('runs the full pilot flow: saveSettings -> createChange -> scan -> disposition -> coverage & gap resolution', async () => {
    const stack = createPhase1TestStack({
      discoveredCandidates: [
        {
          artifactType: 'jira_work_item',
          artifactRef: 'ENG-101',
          relationships: ['specifies'],
          source: 'link_scan',
        },
        {
          artifactType: 'confluence_page',
          artifactRef: 'PAGE-SECRET',
          relationships: ['documents'],
          source: 'link_scan',
        },
      ],
      readabilityByRef: {
        'ENG-101': {
          accessStatus: 'available',
          title: 'Torque Spec Update',
          accessStatusCheckedAt: '2026-11-30T08:00:00.000Z',
          accessStatusSource: 'scan',
          accessStatusContext: 'user',
        },
        'PAGE-SECRET': {
          accessStatus: 'restricted',
          title: 'Secret Supplier Pricing',
          accessStatusCheckedAt: '2026-11-30T08:00:00.000Z',
          accessStatusSource: 'scan',
          accessStatusContext: 'user',
        },
      },
    });

    // 1. Admin configures pilot project in /settings
    const savedConfig = await stack.configResolvers.saveSettings({
      payload: {
        projectIds: ['10001'],
        changeIssueTypeId: '10101',
        partIssueTypeId: '10102',
        supplierIssueTypeId: '10103',
        certificationIssueTypeId: '10104',
        coverageThreshold: 90,
        staleDocumentDays: 90,
        notificationRecipients: ['acc-admin'],
        agentEnabled: false,
        mcpEnabled: false,
        analyticsEnabled: true,
        dataRetentionDays: 2555,
        idempotencyKey: 'cfg-save-1',
      },
      context: ADMIN_CTX,
    });
    expect(savedConfig.projectIds).toEqual(['10001']);
    expect(savedConfig.coverageThreshold).toBe(90);

    const exported = await stack.configResolvers.exportSettings({
      payload: {},
      context: ADMIN_CTX,
    });
    expect(JSON.stringify(exported)).not.toContain('secret');
    expect(JSON.stringify(exported)).not.toContain('token');

    // 2. Maya creates a change in / (FEAT-001)
    stack.seedPart('cloud-pilot-1', 'PART-4402');
    const createdChange = await stack.changeResolvers.createChange({
      payload: {
        jiraIssueKey: 'ECO-42',
        projectId: '10001',
        issueTypeId: '10101',
        title: 'Brake Caliper Bolt Revision',
        description: 'Increase bolt grade for thermal margin',
        changeType: 'design',
        partId: 'PART-4402',
        reason: 'Field reliability improvement',
        implementationDate: '2026-12-15',
        ownerId: 'acc-maya',
        riskLevel: 'high',
      },
      context: MAYA_CTX,
    });
    expect(createdChange.status).toBe('draft');
    expect(createdChange.jiraIssueKey).toBe('ECO-42');

    // Duplicate Jira issue key resolves to the same change record
    const duplicateChange = await stack.changeResolvers.createChange({
      payload: {
        jiraIssueKey: 'ECO-42',
        projectId: '10001',
        issueTypeId: '10101',
        title: 'Duplicate attempt',
        description: 'Duplicate attempt description',
        changeType: 'design',
        partId: 'PART-4402',
        reason: 'Field reliability improvement',
        ownerId: 'acc-maya',
        riskLevel: 'high',
      },
      context: MAYA_CTX,
    });
    expect(duplicateChange.id).toBe(createdChange.id);

    // 3. Maya starts an impact scan and worker processes the batch (FEAT-002)
    const scanStart = await stack.changeResolvers.startScan({
      payload: {
        changeId: createdChange.id,
        idempotencyKey: 'scan-eco-42',
      },
      context: MAYA_CTX,
    });
    expect(scanStart.run.status).toBe('queued');
    expect(stack.queuedBatches).toHaveLength(1);

    await stack.scanWorkerHandler({
      body: stack.queuedBatches[0]!,
      context: MAYA_CTX,
    });

    const scanStatus = await stack.changeResolvers.getScanStatus({
      payload: { changeId: createdChange.id, runId: scanStart.run.id },
      context: MAYA_CTX,
    });
    expect(scanStatus.run.status).toBe('complete');

    const artifacts = await stack.changeResolvers.listImpactArtifacts({
      payload: { changeId: createdChange.id, limit: 50, offset: 0 },
      context: MAYA_CTX,
    });
    expect(artifacts.items).toHaveLength(2);

    const readable = artifacts.items.find((a) => a.artifactRef === 'ENG-101')!;
    const restricted = artifacts.items.find((a) => a.artifactRef === 'PAGE-SECRET')!;
    expect(readable.disposition).toBe('unknown');
    expect(readable.title).toBe('Torque Spec Update');
    // NFR-034: restricted artifact hides title
    expect(restricted.accessStatus).toBe('restricted');
    expect(restricted.title).toBeUndefined();

    // 4. Maya dispositions the readable artifact
    const updated = await stack.changeResolvers.updateArtifactDisposition({
      payload: {
        changeId: createdChange.id,
        artifactId: readable.id,
        disposition: 'affected',
        severity: 'high',
        ownerId: 'acc-maya',
        requiredAction: 'Update torque spec',
        evidenceUrl: 'https://example.atlassian.net/evidence/1',
        rationale: 'Requires torque spec update before production cutover',
      },
      context: MAYA_CTX,
    });
    expect(updated.disposition).toBe('affected');

    // 5. Calculate coverage & verify gaps (FEAT-003)
    // 1 of 2 artifacts is readable+dispositioned (50%), 1 is restricted -> incomplete + unreadable_artifact gap
    const calc1 = await stack.coverageResolvers.calculateCoverage({
      payload: { changeId: createdChange.id, idempotencyKey: 'cov-1' },
      context: MAYA_CTX,
    });
    expect(calc1.summary.artifactCount).toBe(2);
    expect(calc1.summary.coveragePercent).toBe(50);
    expect(calc1.summary.coverageStatus).toBe('incomplete');
    expect(calc1.summary.gaps.some((g) => g.gapType === 'unreadable_artifact')).toBe(true);

    // 6. Accept the unreadable gap with a note -> coverage becomes complete if threshold met,
    // or verify gap resolution closes the gap cleanly.
    const unreadableGap = calc1.summary.gaps.find((g) => g.gapType === 'unreadable_artifact')!;
    const resolved = await stack.coverageResolvers.resolveCoverageGap({
      payload: {
        changeId: createdChange.id,
        gapId: unreadableGap.id,
        action: 'accept',
        resolutionNote:
          'Confirmed with space owner that pricing page is out of scope for torque spec.',
        idempotencyKey: 'gap-resolve-1',
      },
      context: MAYA_CTX,
    });
    expect(resolved.gap.status).toBe('accepted');
    expect(resolved.summary.openGapCount).toBe(0);

    // Verify persisted summary reflects resolved gap
    const finalSummary = await stack.coverageResolvers.getCoverageSummary({
      payload: { changeId: createdChange.id },
      context: MAYA_CTX,
    });
    expect(finalSummary.openGapCount).toBe(0);
  });
});
