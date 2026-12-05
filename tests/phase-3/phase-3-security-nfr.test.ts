// @vitest-environment node
/**
 * Phase 3 Gate — Security, Tenant, and NFR Checks (Issue #143)
 *
 * Verifies NFR-017 (permission denial), NFR-020 (parameterized input), NFR-021 (append-only audit),
 * NFR-024 (tenant isolation), FEAT-012's 24-hour deduplication boundary, and UTC storage.
 */
import { describe, expect, it } from 'vitest';
import { createNotificationResolvers } from '../../src/resolvers/notifications/resolver';
import { createRegistryResolvers } from '../../src/resolvers/registry/resolver';
import { ERROR_CODES } from '../../src/resolvers/lib/errors';
import { createPhase3TestStack } from './helpers/test-stack';

const CLOUD_A = 'cloud-p3-a';
const CLOUD_B = 'cloud-p3-b';
const A = { accountId: 'acc-a', cloudId: CLOUD_A, correlationId: 'corr-a' };
const B = { accountId: 'acc-b', cloudId: CLOUD_B, correlationId: 'corr-b' };

async function configure(stack: ReturnType<typeof createPhase3TestStack>, cloudId: string) {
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
      agentEnabled: true,
      mcpEnabled: true,
      analyticsEnabled: true,
      dataRetentionDays: 2555,
      idempotencyKey: `cfg-${cloudId}`,
    },
    context: { ...A, cloudId },
  });
}

describe('Phase 3 Gate — Security & NFR (NFR-017, NFR-020, NFR-021, NFR-024)', () => {
  it('NFR-024: registry records never cross installations', async () => {
    const stack = createPhase3TestStack();
    await configure(stack, CLOUD_A);
    await configure(stack, CLOUD_B);

    const partA = await stack.registryResolvers.createPart({
      payload: {
        partNumber: 'PN-SHARED',
        name: 'Installation A bolt',
        lifecycleStatus: 'active',
        ownerId: 'acc-a',
      },
      context: A,
    });
    const partB = await stack.registryResolvers.createPart({
      payload: {
        partNumber: 'PN-SHARED',
        name: 'Installation B bolt',
        lifecycleStatus: 'active',
        ownerId: 'acc-b',
      },
      context: B,
    });
    expect(partB.id).not.toBe(partA.id);

    const listA = await stack.registryResolvers.listParts({
      payload: { limit: 25, offset: 0 },
      context: A,
    });
    expect(listA.items.map((part) => part.id)).toEqual([partA.id]);
    expect(listA.items[0]?.name).toBe('Installation A bolt');

    const listB = await stack.registryResolvers.listParts({
      payload: { limit: 25, offset: 0 },
      context: B,
    });
    expect(listB.items.map((part) => part.id)).toEqual([partB.id]);

    await expect(
      stack.registryResolvers.getPart({ payload: { partId: partB.id }, context: A }),
    ).rejects.toMatchObject({ code: ERROR_CODES.NOT_FOUND });
  });

  it('NFR-017: a caller without registry or notification access is denied', async () => {
    const stack = createPhase3TestStack();
    const deniedRegistry = createRegistryResolvers({
      registryService: stack.registryService,
      auth: {
        async canAccessRegistry() {
          return false;
        },
      },
    });
    await expect(
      deniedRegistry.listParts({ payload: { limit: 25, offset: 0 }, context: A }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    const deniedNotifications = createNotificationResolvers({
      notificationService: stack.notificationService,
      auth: {
        async canUseNotifications() {
          return false;
        },
      },
    });
    await expect(
      deniedNotifications.getNotificationPreference({ payload: {}, context: A }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });
  });

  it('NFR-020: record text is stored parameterized and round-trips without executing SQL', async () => {
    const stack = createPhase3TestStack();
    await configure(stack, CLOUD_A);
    const hostile = "Robert'); DROP TABLE part_record;--";
    const part = await stack.registryResolvers.createPart({
      payload: {
        partNumber: 'PN-INJECT',
        name: hostile,
        lifecycleStatus: 'active',
        ownerId: 'acc-a',
      },
      context: A,
    });
    expect(part.name).toBe(hostile);
    const list = await stack.registryResolvers.listParts({
      payload: { limit: 25, offset: 0 },
      context: A,
    });
    expect(list.items.find((entry) => entry.id === part.id)?.name).toBe(hostile);
  });

  it('NFR-021: the audit table rejects update and delete', async () => {
    const stack = createPhase3TestStack();
    await stack.db.execute(
      `INSERT INTO audit_event (
        cloud_id, id, change_id, actor_id, action, target_type, target_id,
        before_value, after_value, reason, correlation_id, occurred_at
      ) VALUES (?, ?, NULL, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)`,
      [
        CLOUD_A,
        'audit-1',
        'acc-a',
        'packet_issued',
        'packet',
        'pkt-1',
        'corr-a',
        '2026-12-04T09:00:00.000Z',
      ],
    );
    await expect(
      stack.db.execute(`UPDATE audit_event SET reason = ? WHERE cloud_id = ? AND id = ?`, [
        'tampered',
        CLOUD_A,
        'audit-1',
      ]),
    ).rejects.toThrow();
    await expect(
      stack.db.execute(`DELETE FROM audit_event WHERE cloud_id = ? AND id = ?`, [
        CLOUD_A,
        'audit-1',
      ]),
    ).rejects.toThrow();
  });

  it('FEAT-012: notification deduplication uses a 24-hour window and timestamps are stored in UTC', async () => {
    const stack = createPhase3TestStack({ now: '2026-12-04T09:00:00.000Z' });
    await configure(stack, CLOUD_A);
    const part = await stack.registryResolvers.createPart({
      payload: {
        partNumber: 'PN-DEDUPE',
        name: 'Dedupe part',
        lifecycleStatus: 'active',
        ownerId: 'acc-a',
      },
      context: A,
    });
    const change = await stack.changeResolvers.createChange({
      payload: {
        jiraIssueKey: 'ECO-401',
        projectId: '10001',
        issueTypeId: '10101',
        title: 'Dedupe change',
        description: 'Dedupe',
        changeType: 'design',
        partId: part.id,
        reason: 'Dedupe',
        ownerId: 'acc-a',
        riskLevel: 'low',
        idempotencyKey: 'chg-dedupe',
      },
      context: A,
    });

    const first = await stack.notificationService.notifyEvent({
      cloudId: CLOUD_A,
      correlationId: 'dedupe-1',
      notificationType: 'approval_request',
      recipientIds: ['acc-a'],
      changeId: change.id,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.created).toHaveLength(1);

    const stored = await stack.db.query<{ created_at: string; updated_at: string }>(
      'SELECT created_at, updated_at FROM notification WHERE cloud_id = ? AND id = ?',
      [CLOUD_A, first.value.created[0]!.id],
    );
    expect(stored.rows[0]?.created_at).toBe('2026-12-04T09:00:00.000Z');
    expect(stored.rows[0]?.created_at.endsWith('Z')).toBe(true);

    // 23 hours later is still inside the window.
    stack.setNow('2026-12-05T08:00:00.000Z');
    const inside = await stack.notificationService.notifyEvent({
      cloudId: CLOUD_A,
      correlationId: 'dedupe-2',
      notificationType: 'approval_request',
      recipientIds: ['acc-a'],
      changeId: change.id,
    });
    expect(inside.ok).toBe(true);
    if (!inside.ok) return;
    expect(inside.value.created).toHaveLength(0);

    // 25 hours after the first notification the window has passed.
    stack.setNow('2026-12-05T10:00:00.000Z');
    const outside = await stack.notificationService.notifyEvent({
      cloudId: CLOUD_A,
      correlationId: 'dedupe-3',
      notificationType: 'approval_request',
      recipientIds: ['acc-a'],
      changeId: change.id,
    });
    expect(outside.ok).toBe(true);
    if (!outside.ok) return;
    expect(outside.value.created).toHaveLength(1);
  });
});
