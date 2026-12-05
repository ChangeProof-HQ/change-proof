// @vitest-environment node
/**
 * Phase 3 Gate — End-to-End Integration Suite (Issue #143)
 *
 * Verifies the Phase 3 workflows against the shipped Forge SQL migrations (0001..0005):
 * - FEAT-009: part/supplier registry, supplier links, backing references, CSV import, scan discovery.
 * - FEAT-010: 30-day watchlist window, Missing derivation, Incorrect document, renewal, coverage gaps.
 * - FEAT-011: drift detection, selective re-scan, stale packet issuance and override audit.
 * - FEAT-012: notification preference, deduplication, access-loss suppression, escalation, reminders.
 */
import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '../../src/resolvers/lib/errors';
import { createPhase3TestStack } from './helpers/test-stack';

const CLOUD = 'cloud-p3';
const ADMIN = { accountId: 'acc-admin', cloudId: CLOUD, correlationId: 'corr-p3-admin' };
const MAYA = { accountId: 'acc-maya', cloudId: CLOUD, correlationId: 'corr-p3-maya' };
const SAM = { accountId: 'acc-sam', cloudId: CLOUD, correlationId: 'corr-p3-sam' };

async function configure(stack: ReturnType<typeof createPhase3TestStack>) {
  await stack.configResolvers.saveSettings({
    payload: {
      projectIds: ['10001'],
      changeIssueTypeId: '10101',
      partIssueTypeId: '10102',
      supplierIssueTypeId: '10103',
      certificationIssueTypeId: '10104',
      coverageThreshold: 90,
      staleDocumentDays: 90,
      notificationRecipients: ['acc-quality'],
      agentEnabled: true,
      mcpEnabled: true,
      analyticsEnabled: true,
      dataRetentionDays: 2555,
      idempotencyKey: `cfg-${Math.random()}`,
    },
    context: ADMIN,
  });
}

async function createPart(
  stack: ReturnType<typeof createPhase3TestStack>,
  overrides: Record<string, unknown> = {},
) {
  return stack.registryResolvers.createPart({
    payload: {
      partNumber: 'PN-100',
      name: 'Bracket assembly',
      lifecycleStatus: 'active',
      ownerId: 'acc-elena',
      ...overrides,
    },
    context: ADMIN,
  });
}

async function createSupplier(
  stack: ReturnType<typeof createPhase3TestStack>,
  overrides: Record<string, unknown> = {},
) {
  return stack.registryResolvers.createSupplier({
    payload: {
      supplierCode: 'SUP-100',
      name: 'Orbit Castings',
      status: 'approved',
      riskTier: 'medium',
      ownerId: 'acc-elena',
      ...overrides,
    },
    context: ADMIN,
  });
}

async function createCertification(
  stack: ReturnType<typeof createPhase3TestStack>,
  overrides: Record<string, unknown>,
) {
  return stack.registryResolvers.createCertification({
    payload: {
      certificationType: 'iso_9001',
      certificateNumber: 'ISO-100',
      scope: 'supplier',
      issuedAt: '2025-01-01',
      expiresAt: '2027-06-01',
      verifiedBy: 'acc-sam',
      verifiedAt: '2025-01-02T10:00:00.000Z',
      ...overrides,
    },
    context: SAM,
  });
}

async function createChange(
  stack: ReturnType<typeof createPhase3TestStack>,
  overrides: Record<string, unknown> = {},
) {
  return stack.changeResolvers.createChange({
    payload: {
      jiraIssueKey: 'ECO-300',
      projectId: '10001',
      issueTypeId: '10101',
      title: 'Bracket revision',
      description: 'Change the bracket material',
      changeType: 'design',
      reason: 'Durability',
      ownerId: 'acc-maya',
      riskLevel: 'high',
      implementationDate: '2027-06-15',
      idempotencyKey: `chg-${Math.random()}`,
      ...overrides,
    },
    context: MAYA,
  });
}

async function scan(
  stack: ReturnType<typeof createPhase3TestStack>,
  changeId: string,
  idempotencyKey = `scan-${Math.random()}`,
) {
  await stack.changeResolvers.startScan({ payload: { changeId, idempotencyKey }, context: MAYA });
  await stack.drainScanBatches();
}

describe('Phase 3 Gate — Registry, Watchlist, Drift, and Notifications (FEAT-009..012)', () => {
  it('FEAT-009: registers parts and suppliers, links them, stores backing references, and proposes them to a scan', async () => {
    const stack = createPhase3TestStack({
      readabilityByRef: {
        'SUP-900': {
          accessStatus: 'available',
          title: 'Supplier issue',
          accessStatusCheckedAt: '2026-12-04T09:00:00.000Z',
          accessStatusSource: 'user',
          accessStatusContext: 'user',
        },
      },
    });
    await configure(stack);

    const part = await createPart(stack, { partNumber: 'PN-1', name: 'Caliper bolt' });
    const supplier = await createSupplier(stack, { supplierCode: 'SUP-1', name: 'Acme' });

    const emptyDetail = await stack.registryResolvers.getPart({
      payload: { partId: part.id },
      context: ADMIN,
    });
    expect(emptyDetail.missingSupplier).toBe(true);
    expect(emptyDetail.suppliers).toHaveLength(0);

    const link = await stack.registryResolvers.linkSupplier({
      payload: {
        partId: part.id,
        supplierId: supplier.id,
        role: 'primary',
        status: 'active',
        approvedAt: '2026-11-01',
      },
      context: ADMIN,
    });
    expect(link.partId).toBe(part.id);

    const detail = await stack.registryResolvers.getPart({
      payload: { partId: part.id },
      context: ADMIN,
    });
    expect(detail.missingSupplier).toBe(false);
    expect(detail.suppliers.map((entry) => entry.supplierId)).toContain(supplier.id);

    // Attach a Jira backing reference; it must resolve before it is stored.
    const backed = await stack.registryResolvers.linkSupplierBacking({
      payload: { supplierId: supplier.id, jiraIssueKey: 'SUP-900' },
      context: ADMIN,
    });
    expect(backed.jiraIssueKey).toBe('SUP-900');

    const supplierDetail = await stack.registryResolvers.getSupplier({
      payload: { supplierId: supplier.id },
      context: ADMIN,
    });
    expect(supplierDetail.backing.references).toEqual([
      { target: 'jira', reference: 'SUP-900', reachability: 'available' },
    ]);

    // A reference that does not resolve is rejected, not stored silently.
    await expect(
      stack.registryResolvers.linkSupplierBacking({
        payload: { supplierId: supplier.id, jiraIssueKey: 'MISSING-404' },
        context: ADMIN,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.VALIDATION_ERROR });

    // A stored reference whose item is later deleted reads as Missing while the record stays usable.
    stack.raw
      .prepare(`UPDATE supplier_record SET confluence_page_id = ? WHERE cloud_id = ? AND id = ?`)
      .run('MISSING-PAGE', CLOUD, supplier.id);
    const missingBacking = await stack.registryResolvers.getSupplier({
      payload: { supplierId: supplier.id },
      context: ADMIN,
    });
    expect(
      missingBacking.backing.references.find((ref) => ref.target === 'confluence')?.reachability,
    ).toBe('missing');
    expect(missingBacking.supplier.supplierCode).toBe('SUP-1');

    // FEAT-009: the linked supplier is proposed as an artifact by the impact scan.
    const change = await createChange(stack, { partId: part.id });
    await scan(stack, change.id);
    const artifacts = await stack.changeResolvers.listImpactArtifacts({
      payload: { changeId: change.id, limit: 50, offset: 0 },
      context: MAYA,
    });
    expect(
      artifacts.items.some(
        (artifact) =>
          artifact.artifactType === 'supplier_record' && artifact.artifactRef === supplier.id,
      ),
    ).toBe(true);
  });

  it('FEAT-009: imports valid CSV rows, rejects invalid rows with reasons, and runs >1,000 rows in the background with progress', async () => {
    const stack = createPhase3TestStack();
    await configure(stack);

    const csv = [
      'partNumber,name,ownerId,lifecycleStatus',
      'PN-CSV-1,Imported bolt,acc-elena,active',
      ',Missing number,acc-elena,active',
      'PN-CSV-3,,acc-elena,active',
    ].join('\n');

    const summary = await stack.registryResolvers.startCsvImport({
      payload: { entityType: 'part', csvText: csv, duplicateStrategy: 'reject' },
      context: ADMIN,
    });
    expect(summary.created).toBe(1);
    expect(summary.rejected).toBe(2);
    expect(summary.errors).toHaveLength(2);
    expect(summary.errors[0]?.row).toBeGreaterThan(0);

    // A duplicate part number is rejected with the merge/link prompt rather than silently duplicated.
    const duplicate = await stack.registryResolvers.startCsvImport({
      payload: {
        entityType: 'part',
        csvText: 'partNumber,name,ownerId,lifecycleStatus\nPN-CSV-1,Duplicate,acc-elena,active',
        duplicateStrategy: 'reject',
      },
      context: ADMIN,
    });
    expect(duplicate.rejected).toBe(1);
    expect(duplicate.errors[0]?.message).toMatch(/merge or link/i);

    // FEAT-009: above 1,000 rows runs in the background and reports progress.
    const header = 'partNumber,name,ownerId,lifecycleStatus';
    const rows = Array.from(
      { length: 1005 },
      (_, index) => `PN-BG-${index},Bulk ${index},acc-elena,active`,
    );
    const background = await stack.registryResolvers.startCsvImport({
      payload: {
        entityType: 'part',
        csvText: [header, ...rows].join('\n'),
        duplicateStrategy: 'reject',
      },
      context: ADMIN,
    });
    expect(background.background).toBe(true);
    expect(background.stage).toBe('queued');
    expect(background.totalRows).toBe(1005);

    await stack.drainImports();
    const progress = await stack.registryResolvers.getCsvImportStatus({
      payload: { jobId: background.jobId },
      context: ADMIN,
    });
    expect(progress.stage).toBe('completed');
    expect(progress.processedRows).toBe(1005);
    expect(progress.created).toBe(1005);
  });

  it('FEAT-010: watchlist applies the exact 30-day calendar window, Missing derivation, and incorrect-document independence', async () => {
    const stack = createPhase3TestStack({ now: '2026-12-04T09:00:00.000Z' });
    await configure(stack);

    const supplier = await createSupplier(stack, { supplierCode: 'SUP-WATCH' });
    const suspended = await createSupplier(stack, {
      supplierCode: 'SUP-SUSP',
      status: 'suspended',
    });

    // 30 days (2027-01-03) is Expiring; 31 days (2027-01-04) is Valid; today is Expiring; yesterday is Expired.
    const thirty = await createCertification(stack, {
      certificateNumber: 'ISO-30',
      supplierId: supplier.id,
      expiresAt: '2027-01-03',
    });
    const thirtyOne = await createCertification(stack, {
      certificateNumber: 'ISO-31',
      supplierId: suspended.id,
      expiresAt: '2027-01-04',
    });
    await createCertification(stack, {
      certificateNumber: 'ISO-TODAY',
      supplierId: supplier.id,
      expiresAt: '2026-12-04',
    });
    await createCertification(stack, {
      certificateNumber: 'ISO-EXPIRED',
      supplierId: supplier.id,
      expiresAt: '2026-12-03',
    });

    const byNumber = async (number: string) => {
      const list = await stack.registryResolvers.getCertificationWatchlist({
        payload: {},
        context: ADMIN,
      });
      return list.items.find((item) => item.certification?.certificateNumber === number);
    };

    expect((await byNumber('ISO-30'))?.status).toBe('expiring');
    expect((await byNumber('ISO-31'))?.status).toBe('valid');
    expect((await byNumber('ISO-TODAY'))?.status).toBe('expiring');
    expect((await byNumber('ISO-EXPIRED'))?.status).toBe('expired');

    // Expired makes the supplier At risk (FEAT-010).
    const supplierDetail = await stack.registryResolvers.getSupplier({
      payload: { supplierId: supplier.id },
      context: ADMIN,
    });
    expect(supplierDetail.atRisk).toBe(true);

    // A supplier with no current certificate is Missing, not Valid; Suspended is never Missing.
    const orphan = await createSupplier(stack, { supplierCode: 'SUP-MISSING' });
    const revoked = await createSupplier(stack, { supplierCode: 'SUP-REVOKED' });
    const revokedCert = await createCertification(stack, {
      certificateNumber: 'ISO-REVOKED',
      supplierId: revoked.id,
      expiresAt: '2027-06-01',
    });
    await stack.registryResolvers.revokeCertification({
      payload: { certificationId: revokedCert.id, reason: 'Withdrawn' },
      context: SAM,
    });

    const all = await stack.registryResolvers.getCertificationWatchlist({
      payload: {},
      context: ADMIN,
    });
    const missingIds = all.items
      .filter((item) => item.status === 'missing')
      .map((item) => item.supplierId);
    expect(missingIds).toContain(orphan.id);
    expect(missingIds).toContain(revoked.id);
    expect(missingIds).not.toContain(suspended.id);

    const missingOnly = await stack.registryResolvers.getCertificationWatchlist({
      payload: { status: 'missing' },
      context: ADMIN,
    });
    expect(missingOnly.items.every((item) => item.status === 'missing')).toBe(true);

    // A type/scope/expiry filter never returns a Missing row.
    const scoped = await stack.registryResolvers.getCertificationWatchlist({
      payload: { certificationType: 'iso_9001' },
      context: ADMIN,
    });
    expect(scoped.items.some((item) => item.status === 'missing')).toBe(false);

    // A current Unverified certificate clears Missing but cannot clear a gap.
    const unverified = await createSupplier(stack, { supplierCode: 'SUP-UNVERIFIED' });
    await createCertification(stack, {
      certificateNumber: 'ISO-UNVERIFIED',
      supplierId: unverified.id,
      expiresAt: '2027-06-01',
      verifiedAt: undefined,
      verifiedBy: undefined,
    });
    const unverifiedDetail = await stack.registryResolvers.getSupplier({
      payload: { supplierId: unverified.id },
      context: ADMIN,
    });
    expect(unverifiedDetail.certifications[0]?.effectiveStatus).toBe('unverified');
    expect(unverifiedDetail.certifications[0]?.canClearGap).toBe(false);

    // Incorrect document is independent of expiry and cannot clear a gap.
    const flagged = await stack.registryResolvers.flagCertificationDocument({
      payload: {
        certificationId: thirtyOne.id,
        documentIssue: 'wrong_supplier',
        documentIssueNote: 'Evidence names Orbit Castings.',
      },
      context: SAM,
    });
    expect(flagged.documentStatus).toBe('incorrect');
    expect(flagged.status).toBe('valid');
    expect(flagged.canClearGap).toBe(false);

    const validOnly = await stack.registryResolvers.getCertificationWatchlist({
      payload: { status: 'valid' },
      context: ADMIN,
    });
    expect(validOnly.items.map((item) => item.certification?.id)).not.toContain(thirtyOne.id);

    const incorrectOnly = await stack.registryResolvers.getCertificationWatchlist({
      payload: { documentStatus: 'incorrect' },
      context: ADMIN,
    });
    expect(incorrectOnly.items.map((item) => item.certification?.id)).toContain(thirtyOne.id);

    // FEAT-010: a supplier covered by an Incorrect document certificate shows At risk.
    const flaggedSupplier = await stack.registryResolvers.getSupplier({
      payload: { supplierId: suspended.id },
      context: ADMIN,
    });
    expect(flaggedSupplier.atRisk).toBe(true);

    // Clearing requires replacement evidence that differs from the flagged evidence.
    await expect(
      stack.registryResolvers.clearCertificationDocument({
        payload: { certificationId: thirtyOne.id, evidenceUrl: undefined as unknown as string },
        context: SAM,
      }),
    ).rejects.toThrow();
    const stillFlagged = await stack.registryResolvers.getCertification({
      payload: { certificationId: thirtyOne.id },
      context: ADMIN,
    });
    expect(stillFlagged.certification.documentStatus).toBe('incorrect');

    // Renewal supersedes the prior certificate and restores the current record.
    const renewed = await stack.registryResolvers.renewCertification({
      payload: {
        certificationId: thirty.id,
        certificateNumber: 'ISO-30-RENEWED',
        issuedAt: '2026-12-01',
        expiresAt: '2028-01-03',
        evidenceUrl: 'https://docs.example/renewed.pdf',
      },
      context: SAM,
    });
    expect(renewed.certificateNumber).toBe('ISO-30-RENEWED');
    expect(stack.renewalNotifications).toContain(renewed.id);
    const prior = await stack.registryResolvers.getCertification({
      payload: { certificationId: thirty.id },
      context: ADMIN,
    });
    expect(prior.certification.status).toBe('superseded');

    // A revoked certificate cannot be edited back to Valid without replacement evidence.
    await expect(
      stack.registryResolvers.updateCertification({
        payload: { certificationId: revokedCert.id, status: 'valid' },
        context: SAM,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.CONFLICT });
  });

  it('FEAT-010: a linked Incorrect document certificate raises an incorrect_certificate gap and keeps coverage incomplete', async () => {
    const stack = createPhase3TestStack({ now: '2026-12-04T09:00:00.000Z' });
    await configure(stack);

    const part = await createPart(stack, { partNumber: 'PN-GAP' });
    const supplier = await createSupplier(stack, { supplierCode: 'SUP-GAP' });
    await stack.registryResolvers.linkSupplier({
      payload: { partId: part.id, supplierId: supplier.id, role: 'primary', status: 'active' },
      context: ADMIN,
    });
    const cert = await createCertification(stack, {
      certificateNumber: 'ISO-GAP',
      supplierId: supplier.id,
      expiresAt: '2026-12-20',
    });
    await stack.registryResolvers.flagCertificationDocument({
      payload: { certificationId: cert.id, documentIssue: 'unreadable_evidence' },
      context: SAM,
    });

    const change = await createChange(stack, { partId: part.id, jiraIssueKey: 'ECO-301' });
    await scan(stack, change.id);
    const coverage = await stack.coverageResolvers.calculateCoverage({
      payload: { changeId: change.id, idempotencyKey: 'cov-gap-1' },
      context: MAYA,
    });

    const gapTypes = coverage.summary.gaps.map((gap) => gap.gapType);
    expect(gapTypes).toContain('incorrect_certificate');
    // The certificate also expires before the 2027-06-15 implementation date.
    expect(gapTypes).toContain('expiring_certification');
    expect(coverage.summary.isComplete).toBe(false);
    expect(coverage.summary.coverageStatus).not.toBe('complete');
  });

  it('FEAT-011: detects drift, marks coverage stale, and re-scans only changed rows', async () => {
    const stack = createPhase3TestStack({
      discoveredCandidates: [
        {
          artifactType: 'jira_work_item',
          artifactRef: 'ENG-511',
          relationships: ['specifies'],
          source: 'link_scan',
        },
        {
          artifactType: 'confluence_page',
          artifactRef: '9011',
          relationships: ['documents'],
          source: 'link_scan',
        },
      ],
    });
    await configure(stack);
    const part = await createPart(stack, { partNumber: 'PN-DRIFT' });
    const change = await createChange(stack, { partId: part.id, jiraIssueKey: 'ECO-302' });
    await scan(stack, change.id);

    const before = await stack.changeResolvers.listImpactArtifacts({
      payload: { changeId: change.id, limit: 50, offset: 0 },
      context: MAYA,
    });
    for (const artifact of before.items) {
      await stack.changeResolvers.updateArtifactDisposition({
        payload: {
          changeId: change.id,
          artifactId: artifact.id,
          disposition: 'affected',
          rationale: 'Assessed at revision A',
          idempotencyKey: `disp-${artifact.id}`,
        },
        context: MAYA,
      });
    }

    stack.setDriftState({
      'jira_work_item:ENG-511': { exists: true },
      'confluence_page:9011': {
        exists: true,
        lastModifiedAt: '2030-01-01T00:00:00.000Z',
        contentRevision: '9',
      },
    });

    const drift = await stack.changeResolvers.checkChangeDrift({
      payload: { changeId: change.id },
      context: MAYA,
    });
    expect(drift.stale).toBe(true);
    expect(drift.changedCount).toBe(1);
    expect(drift.findings[0]?.artifactRef).toBe('9011');
    expect(drift.findings[0]?.reasons).toContain('content');

    const staleChange = await stack.changeResolvers.getChange({
      payload: { changeId: change.id },
      context: MAYA,
    });
    expect(staleChange.coverageStatus).toBe('stale');

    // Selective re-scan probes the drifted row, leaves the unchanged row alone, and marks removed rows missing.
    stack.queuedBatches.length = 0;
    await stack.changeResolvers.startScan({
      payload: { changeId: change.id, mode: 'changed', idempotencyKey: 'rescan-1' },
      context: MAYA,
    });
    await stack.drainScanBatches();

    const after = await stack.changeResolvers.listImpactArtifacts({
      payload: { changeId: change.id, limit: 50, offset: 0 },
      context: MAYA,
    });
    const changedRow = after.items.find((artifact) => artifact.artifactRef === '9011');
    const unchangedRow = after.items.find((artifact) => artifact.artifactRef === 'ENG-511');
    expect(changedRow?.disposition).toBe('unknown');
    expect(unchangedRow?.disposition).toBe('affected');
  });

  it('FEAT-011: a stale packet cannot be issued without a recorded override, and the override writes an audit event', async () => {
    const stack = createPhase3TestStack({
      discoveredCandidates: [
        {
          artifactType: 'jira_work_item',
          artifactRef: 'ENG-512',
          relationships: ['specifies'],
          source: 'link_scan',
        },
      ],
    });
    await configure(stack);
    const part = await createPart(stack, { partNumber: 'PN-STALE' });
    const change = await createChange(stack, { partId: part.id, jiraIssueKey: 'ECO-303' });
    await scan(stack, change.id);

    // Move coverage to stale after assessment.
    stack.setDriftState({
      'jira_work_item:ENG-512': {
        exists: true,
        lastModifiedAt: '2030-01-01T00:00:00.000Z',
      },
    });
    const drift = await stack.changeResolvers.checkChangeDrift({
      payload: { changeId: change.id },
      context: MAYA,
    });
    expect(drift.stale).toBe(true);

    const packet = await stack.coverageResolvers.generatePacket({
      payload: { changeId: change.id, idempotencyKey: 'pkt-stale-gen' },
      context: ADMIN,
    });
    expect(packet.coverageSummary.coverageStatus).toBe('stale');

    await expect(
      stack.coverageResolvers.issuePacket({
        payload: {
          changeId: change.id,
          packetId: packet.packet.id,
          idempotencyKey: 'pkt-stale-issue',
        },
        context: ADMIN,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.CONFLICT });

    const overrideReason = 'Board accepted the stale register at the 4 December meeting.';
    const issued = await stack.coverageResolvers.issuePacket({
      payload: {
        changeId: change.id,
        packetId: packet.packet.id,
        staleOverrideReason: overrideReason,
        idempotencyKey: 'pkt-stale-override',
      },
      context: ADMIN,
    });
    expect(issued.packet.status).toBe('issued');

    const audit = await stack.db.query<{ reason: string | null; action: string }>(
      `SELECT reason, action FROM audit_event WHERE cloud_id = ? AND change_id = ?`,
      [CLOUD, change.id],
    );
    expect(
      audit.rows.some((row) => row.action === 'packet_issued' && row.reason === overrideReason),
    ).toBe(true);
  });

  it('FEAT-012: notifications honour preference, deduplicate within 24 hours, suppress on access loss, and escalate inactive users', async () => {
    const stack = createPhase3TestStack({ now: '2026-12-04T09:00:00.000Z' });
    await configure(stack);
    const part = await createPart(stack, { partNumber: 'PN-NOTIF' });
    const change = await createChange(stack, {
      partId: part.id,
      jiraIssueKey: 'ECO-304',
      ownerId: 'acc-maya',
    });
    const secondChange = await createChange(stack, {
      partId: part.id,
      jiraIssueKey: 'ECO-306',
      ownerId: 'acc-maya',
    });

    // A user with no saved preference receives in-app only.
    const preference = await stack.notificationResolvers.getNotificationPreference({
      payload: {},
      context: MAYA,
    });
    expect(preference.channel).toBe('in_app');

    const first = await stack.notificationService.notifyEvent({
      cloudId: CLOUD,
      correlationId: 'notif-1',
      notificationType: 'approval_request',
      recipientIds: ['acc-maya'],
      changeId: change.id,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.created).toHaveLength(1);
    expect(first.value.created[0]?.channel).toBe('in_app');
    expect(stack.sentEmails).toHaveLength(0);

    const unread = await stack.notificationResolvers.listNotifications({
      payload: { unreadOnly: true },
      context: MAYA,
    });
    expect(unread.unreadCount).toBe(1);
    expect(unread.items[0]?.readAt).toBeUndefined();

    await stack.notificationResolvers.markNotificationsRead({
      payload: { notificationIds: [first.value.created[0]!.id] },
      context: MAYA,
    });
    const afterRead = await stack.notificationResolvers.listNotifications({
      payload: { unreadOnly: true },
      context: MAYA,
    });
    expect(afterRead.unreadCount).toBe(0);

    // Channel preference: in-app only never sends email; both sends email and suppresses duplicates in 24h.
    await stack.notificationResolvers.saveNotificationPreference({
      payload: { channel: 'both' },
      context: MAYA,
    });
    const bothFirst = await stack.notificationService.notifyEvent({
      cloudId: CLOUD,
      correlationId: 'notif-2',
      notificationType: 'drift_detected',
      recipientIds: ['acc-maya'],
      changeId: secondChange.id,
    });
    expect(bothFirst.ok).toBe(true);
    if (!bothFirst.ok) return;
    expect(bothFirst.value.created.map((item) => item.channel).sort()).toEqual(['email', 'in_app']);
    expect(stack.sentEmails).toHaveLength(1);

    const duplicate = await stack.notificationService.notifyEvent({
      cloudId: CLOUD,
      correlationId: 'notif-3',
      notificationType: 'drift_detected',
      recipientIds: ['acc-maya'],
      changeId: secondChange.id,
    });
    expect(duplicate.ok).toBe(true);
    if (!duplicate.ok) return;
    expect(duplicate.value.created).toHaveLength(0);
    expect(duplicate.value.suppressed).toBe(2);

    // A recipient who lost access to the change receives nothing for it.
    stack.setChangeAccess('acc-maya', 'ECO-304', false);
    const suppressed = await stack.notificationService.notifyEvent({
      cloudId: CLOUD,
      correlationId: 'notif-4',
      notificationType: 'scan_complete',
      recipientIds: ['acc-maya'],
      changeId: change.id,
    });
    expect(suppressed.ok).toBe(true);
    if (!suppressed.ok) return;
    expect(suppressed.value.created).toHaveLength(0);

    // An inactive user escalates to the configured escalation recipient.
    stack.setChangeAccess('acc-maya', 'ECO-304', true);
    stack.setUserActive('acc-maya', false);
    const escalated = await stack.notificationService.notifyEvent({
      cloudId: CLOUD,
      correlationId: 'notif-5',
      notificationType: 'scan_complete',
      recipientIds: ['acc-maya'],
      changeId: change.id,
    });
    expect(escalated.ok).toBe(true);
    if (!escalated.ok) return;
    expect(escalated.value.escalatedRecipients).toContain('acc-maya');
    expect(escalated.value.created.every((item) => item.recipientId === 'acc-quality')).toBe(true);
  });

  it('FEAT-012: scheduled checks send the two-day reminder, three-day escalation, watchlist notice, and approval request', async () => {
    const stack = createPhase3TestStack({ now: '2026-12-04T09:00:00.000Z' });
    await configure(stack);
    const part = await createPart(stack, { partNumber: 'PN-REMIND' });
    const supplier = await createSupplier(stack, { supplierCode: 'SUP-REMIND' });
    await stack.registryResolvers.linkSupplier({
      payload: { partId: part.id, supplierId: supplier.id, role: 'primary', status: 'active' },
      context: ADMIN,
    });
    await createCertification(stack, {
      certificateNumber: 'ISO-REMIND',
      supplierId: supplier.id,
      expiresAt: '2026-12-14',
    });
    const change = await createChange(stack, {
      partId: part.id,
      jiraIssueKey: 'ECO-305',
      ownerId: 'acc-maya',
    });
    await scan(stack, change.id);

    // Due in two days and overdue by three days on two different artifacts.
    const artifacts = await stack.changeResolvers.listImpactArtifacts({
      payload: { changeId: change.id, limit: 50, offset: 0 },
      context: MAYA,
    });
    expect(artifacts.items.length).toBeGreaterThanOrEqual(2);
    const [dueSoon, overdue] = artifacts.items;
    stack.raw
      .prepare(
        `UPDATE impact_artifact SET disposition_due_at = ?, disposition = 'affected', owner_id = ? WHERE cloud_id = ? AND id = ?`,
      )
      .run('2026-12-06T09:00:00.000Z', 'acc-maya', CLOUD, dueSoon!.id);
    stack.raw
      .prepare(
        `UPDATE impact_artifact SET disposition_due_at = ?, disposition = 'affected', owner_id = ? WHERE cloud_id = ? AND id = ?`,
      )
      .run('2026-12-01T09:00:00.000Z', 'acc-maya', CLOUD, overdue!.id);

    const run = await stack.notificationService.runScheduledChecks({
      cloudId: CLOUD,
      correlationId: 'scheduled-1',
    });
    expect(run.ok).toBe(true);
    if (!run.ok) return;

    const mayaFeed = await stack.notificationResolvers.listNotifications({
      payload: { limit: 100 },
      context: MAYA,
    });
    expect(mayaFeed.items.some((item) => item.notificationType === 'disposition_reminder')).toBe(
      true,
    );
    expect(mayaFeed.items.some((item) => item.notificationType === 'disposition_overdue')).toBe(
      true,
    );

    const qualityFeed = await stack.notificationResolvers.listNotifications({
      payload: { limit: 100 },
      context: { accountId: 'acc-quality', cloudId: CLOUD, correlationId: 'corr-quality' },
    });
    expect(
      qualityFeed.items.some((item) => item.notificationType === 'certification_expiring'),
    ).toBe(true);
    // The overdue escalation also reaches the quality manager.
    expect(qualityFeed.items.some((item) => item.notificationType === 'disposition_overdue')).toBe(
      true,
    );

    // Issuing a packet makes the approval sweep request a decision from the quality role assignee.
    const packet = await stack.coverageResolvers.generatePacket({
      payload: { changeId: change.id, idempotencyKey: 'pkt-notif-gen' },
      context: ADMIN,
    });
    await stack.coverageResolvers.issuePacket({
      payload: {
        changeId: change.id,
        packetId: packet.packet.id,
        idempotencyKey: 'pkt-notif-issue',
      },
      context: ADMIN,
    });

    // Move the clock past 24 hours so suppression does not hide the approval request.
    stack.setNow('2026-12-05T10:00:00.000Z');
    const secondRun = await stack.notificationService.runScheduledChecks({
      cloudId: CLOUD,
      correlationId: 'scheduled-2',
    });
    expect(secondRun.ok).toBe(true);

    const approvalFeed = await stack.notificationResolvers.listNotifications({
      payload: { limit: 100 },
      context: { accountId: 'acc-quality', cloudId: CLOUD, correlationId: 'corr-quality-2' },
    });
    expect(approvalFeed.items.some((item) => item.notificationType === 'approval_request')).toBe(
      true,
    );
  });
});
