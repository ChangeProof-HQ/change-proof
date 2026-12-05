// @vitest-environment node
/**
 * Unit tests for the Notification Service.
 * Specs: FEAT-011, FEAT-012, architecture.md (Notification Service), NFR-011, NFR-024.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createNotificationService,
  NOTIFICATION_DEFAULTS,
  type NotificationConfig,
  type NotificationDeliveryPort,
  type NotificationService,
  type SqlDatabase,
  type SqlExecutor,
  type SqlParameter,
} from './index';

const NOW = '2026-12-04T09:00:00.000Z';
const CLOUD = 'cloud-1';

function createSqliteTestDb(): { db: SqlDatabase; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  const migrationsDir = path.join(process.cwd(), 'migrations');
  for (const file of fs
    .readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    raw.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
  }

  const toParams = (params: readonly SqlParameter[]) =>
    params.map((value) => (typeof value === 'boolean' ? (value ? 1 : 0) : value));

  const executor: SqlExecutor = {
    async query<Row = Record<string, unknown>>(sql: string, params: readonly SqlParameter[]) {
      return { rows: raw.prepare(sql).all(...toParams(params)) as Row[] };
    },
    async execute(sql: string, params: readonly SqlParameter[]) {
      const info = raw.prepare(sql).run(...toParams(params));
      return { changes: Number(info.changes) };
    },
  };

  const db: SqlDatabase = {
    query: executor.query,
    execute: executor.execute,
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      raw.exec('BEGIN IMMEDIATE');
      try {
        const value = await fn(executor);
        raw.exec('COMMIT');
        return value;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
  };

  return { db, raw };
}

interface Harness {
  service: NotificationService;
  raw: DatabaseSync;
  emails: Array<{ recipientId: string; subject: string; changeKey?: string }>;
  analyticsEvents: string[];
  setActive(accountId: string, active: boolean): void;
  setAccess(accountId: string, changeKey: string, allowed: boolean): void;
  failEmailFor(recipientId: string, fail: boolean): void;
  advance(ms: number): void;
}

function createHarness(overrides: Partial<NotificationConfig> = {}): Harness {
  const { db, raw } = createSqliteTestDb();
  const emails: Array<{ recipientId: string; subject: string; changeKey?: string }> = [];
  const active = new Map<string, boolean>();
  const access = new Map<string, boolean>();
  const failing = new Set<string>();
  let clock = new Date(NOW).valueOf();
  let idCounter = 0;

  const config: NotificationConfig = {
    notificationRecipients: ['qm-1'],
    approvalRoleAssignees: { quality: ['qm-1'] },
    ...overrides,
  };

  const deliveryPort: NotificationDeliveryPort = {
    async isUserActive({ accountId }) {
      const state = active.get(accountId);
      return state === undefined ? 'active' : state ? 'active' : 'inactive';
    },
    async canAccessChange({ accountId, changeKey }) {
      return access.get(`${accountId}:${changeKey}`) ?? true;
    },
    async sendEmail(message) {
      if (failing.has(message.recipientId)) {
        throw new Error('provider unavailable');
      }
      emails.push({
        recipientId: message.recipientId,
        subject: message.subject,
        ...(message.changeKey ? { changeKey: message.changeKey } : {}),
      });
    },
  };

  const analyticsEvents: string[] = [];
  const analytics = {
    async emit(input: unknown) {
      const parsed = input as { event: { name: string } };
      analyticsEvents.push(parsed.event.name);
      return { ok: true as const, value: { accepted: true } };
    },
  };
  const service = createNotificationService({
    db,
    analytics,
    configPort: {
      async getNotificationConfig() {
        return { ok: true, value: config };
      },
    },
    deliveryPort,
    assignments: {
      async listDueDispositions({ fromIso, toIso }) {
        return raw
          .prepare(
            `SELECT a.id AS artifact_id, a.change_id, a.owner_id AS artifact_owner_id,
               c.owner_id AS change_owner_id, c.jira_issue_key, a.disposition_due_at
             FROM impact_artifact a
             JOIN change_record c ON c.cloud_id = a.cloud_id AND c.id = a.change_id
             WHERE a.cloud_id = ? AND a.disposition_due_at IS NOT NULL AND a.evidence_url IS NULL
               AND a.disposition_due_at >= ? AND a.disposition_due_at <= ?`,
          )
          .all(CLOUD, fromIso, toIso)
          .map((row) => {
            const typed = row as Record<string, string | null>;
            return {
              artifactId: typed.artifact_id as string,
              changeId: typed.change_id as string,
              jiraIssueKey: typed.jira_issue_key as string,
              ...(typed.artifact_owner_id
                ? { artifactOwnerId: typed.artifact_owner_id as string }
                : {}),
              changeOwnerId: typed.change_owner_id as string,
              dispositionDueAt: typed.disposition_due_at as string,
            };
          });
      },
      async listOverdueDispositions({ beforeIso }) {
        return raw
          .prepare(
            `SELECT a.id AS artifact_id, a.change_id, a.owner_id AS artifact_owner_id,
               c.owner_id AS change_owner_id, c.jira_issue_key, a.disposition_due_at
             FROM impact_artifact a
             JOIN change_record c ON c.cloud_id = a.cloud_id AND c.id = a.change_id
             WHERE a.cloud_id = ? AND a.disposition_due_at IS NOT NULL AND a.evidence_url IS NULL
               AND a.disposition_due_at <= ?`,
          )
          .all(CLOUD, beforeIso)
          .map((row) => {
            const typed = row as Record<string, string | null>;
            return {
              artifactId: typed.artifact_id as string,
              changeId: typed.change_id as string,
              jiraIssueKey: typed.jira_issue_key as string,
              ...(typed.artifact_owner_id
                ? { artifactOwnerId: typed.artifact_owner_id as string }
                : {}),
              changeOwnerId: typed.change_owner_id as string,
              dispositionDueAt: typed.disposition_due_at as string,
            };
          });
      },
      async listExpiringCertifications({ fromDate, toDate }) {
        return raw
          .prepare(
            `SELECT id, certificate_number, expires_at FROM certification_record
             WHERE cloud_id = ? AND status IN ('valid', 'expiring') AND verified_at IS NOT NULL
               AND expires_at >= ? AND expires_at <= ?`,
          )
          .all(CLOUD, fromDate, toDate)
          .map((row) => {
            const typed = row as Record<string, string>;
            return {
              certificationId: typed.id as string,
              certificateNumber: typed.certificate_number as string,
              expiresAt: typed.expires_at as string,
            };
          });
      },
      async listIssuedPackets() {
        return raw
          .prepare(
            `SELECT p.id AS packet_id, p.change_id, p.required_roles, c.jira_issue_key
             FROM packet p JOIN change_record c ON c.cloud_id = p.cloud_id AND c.id = p.change_id
             WHERE p.cloud_id = ? AND p.status = 'issued'`,
          )
          .all(CLOUD)
          .map((row) => {
            const typed = row as Record<string, string | null>;
            return {
              packetId: typed.packet_id as string,
              changeId: typed.change_id as string,
              jiraIssueKey: typed.jira_issue_key as string,
              requiredRoles: typed.required_roles
                ? (JSON.parse(typed.required_roles) as string[])
                : [],
            };
          });
      },
      async getChangeContext({ changeId }) {
        const row = raw
          .prepare(
            `SELECT jira_issue_key, owner_id FROM change_record WHERE cloud_id = ? AND id = ?`,
          )
          .get(CLOUD, changeId) as { jira_issue_key: string; owner_id: string } | undefined;
        return row ? { jiraIssueKey: row.jira_issue_key, ownerId: row.owner_id } : null;
      },
      async getDeliveryIssueKey({ reference }) {
        if (reference.changeId) {
          const row = raw
            .prepare(
              `SELECT jira_issue_key FROM change_record WHERE cloud_id = ? AND id = ? LIMIT 1`,
            )
            .get(CLOUD, reference.changeId) as { jira_issue_key: string } | undefined;
          if (row) return row.jira_issue_key;
        }
        if (reference.artifactId) {
          const row = raw
            .prepare(
              `SELECT c.jira_issue_key FROM impact_artifact a
               JOIN change_record c ON c.cloud_id = a.cloud_id AND c.id = a.change_id
               WHERE a.cloud_id = ? AND a.id = ? LIMIT 1`,
            )
            .get(CLOUD, reference.artifactId) as { jira_issue_key: string } | undefined;
          if (row) return row.jira_issue_key;
        }
        return undefined;
      },
    },
    now: () => new Date(clock).toISOString(),
    generateId: () => {
      idCounter += 1;
      return `ntf-${idCounter}`;
    },
  });

  return {
    service,
    raw,
    emails,
    analyticsEvents,
    setActive(accountId, isActive) {
      active.set(accountId, isActive);
    },
    setAccess(accountId, changeKey, allowed) {
      access.set(`${accountId}:${changeKey}`, allowed);
    },
    failEmailFor(recipientId, fail) {
      if (fail) failing.add(recipientId);
      else failing.delete(recipientId);
    },
    advance(ms) {
      clock += ms;
    },
  };
}

function seedChange(raw: DatabaseSync): void {
  raw
    .prepare(
      `INSERT INTO change_record (cloud_id, id, jira_issue_key, project_id, title, description, change_type, reason, disposition, status, owner_id, created_by, risk_level, coverage_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      CLOUD,
      'chg-1',
      'ENG-101',
      '10001',
      'Seal change',
      'Replace seal',
      'material',
      'Supplier notice',
      'pending',
      'assessing',
      'owner-1',
      'owner-1',
      'medium',
      'incomplete',
      NOW,
      NOW,
    );
}

function seedArtifact(
  raw: DatabaseSync,
  dueAt: string | null,
  ownerId: string | null = 'artifact-owner',
): void {
  raw
    .prepare(
      `INSERT INTO impact_artifact (cloud_id, id, change_id, artifact_type, artifact_ref, relationships, access_status, access_status_checked_at, access_status_source, access_status_context, disposition, severity, owner_id, source, disposition_due_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      CLOUD,
      'art-1',
      'chg-1',
      'confluence_page',
      'page-1',
      JSON.stringify(['documents']),
      'available',
      NOW,
      'scan',
      'user',
      'unknown',
      'medium',
      ownerId,
      'graph_scan',
      dueAt,
      NOW,
      NOW,
    );
}

function seedCertification(raw: DatabaseSync): void {
  raw
    .prepare(
      `INSERT INTO part_record (cloud_id, id, part_number, name, lifecycle_status, owner_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(CLOUD, 'part-1', 'PN-1', 'Valve', 'active', 'owner-1', NOW, NOW);
  raw
    .prepare(
      `INSERT INTO certification_record (cloud_id, id, certification_type, certificate_number, scope, part_id, issued_at, expires_at, status, verified_by, verified_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      CLOUD,
      'cert-1',
      'iso_9001',
      'CERT-1',
      'part',
      'part-1',
      '2025-12-01',
      '2026-12-20',
      'expiring',
      'qm-1',
      NOW,
      NOW,
      NOW,
    );
}

function seedPacket(raw: DatabaseSync): void {
  raw
    .prepare(
      `INSERT INTO coverage_run (cloud_id, id, change_id, status, scanner_version, artifact_count, decided_count, gap_count, coverage_percent, triggered_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(CLOUD, 'run-1', 'chg-1', 'complete', '1', 1, 0, 0, 0, 'owner-1', NOW);
  raw
    .prepare(
      `INSERT INTO packet (cloud_id, id, change_id, version, coverage_run_id, status, generated_by, generated_at, summary, required_roles, approval_due_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      CLOUD,
      'pkt-1',
      'chg-1',
      1,
      'run-1',
      'issued',
      'owner-1',
      NOW,
      'Coverage packet',
      JSON.stringify(['quality']),
      '2026-12-10T00:00:00.000Z',
      NOW,
    );
}

describe('Notification Service (FEAT-012)', () => {
  let harness: Harness;

  beforeEach(() => {
    harness = createHarness();
  });

  it('defaults a user with no saved preference to in-app notifications', async () => {
    seedChange(harness.raw);
    const preference = await harness.service.getPreference({
      cloudId: CLOUD,
      userId: 'owner-1',
      correlationId: 'corr-1',
    });
    expect(preference.ok && preference.value.channel).toBe('in_app');

    const result = await harness.service.notifyEvent({
      cloudId: CLOUD,
      correlationId: 'corr-1',
      notificationType: 'scan_complete',
      recipientIds: ['owner-1'],
      changeId: 'chg-1',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.created).toHaveLength(1);
    expect(result.value.created[0]).toMatchObject({
      channel: 'in_app',
      deliveryStatus: 'delivered',
      attemptCount: 0,
    });
    expect(result.value.created[0]?.readAt).toBeUndefined();
    expect(harness.emails).toHaveLength(0);
  });

  it('emits notification_delivered when a notification reaches delivered', async () => {
    seedChange(harness.raw);
    const result = await harness.service.notifyEvent({
      cloudId: CLOUD,
      correlationId: 'corr-1',
      notificationType: 'scan_complete',
      recipientIds: ['owner-1'],
      changeId: 'chg-1',
    });
    expect(result.ok).toBe(true);
    expect(
      harness.analyticsEvents.filter((name) => name === 'notification_delivered'),
    ).toHaveLength(1);
  });

  it('sends no email for a user who chose in-app only', async () => {
    seedChange(harness.raw);
    await harness.service.savePreference({
      cloudId: CLOUD,
      userId: 'owner-1',
      correlationId: 'corr-1',
      channel: 'in_app',
    });
    const result = await harness.service.notifyEvent({
      cloudId: CLOUD,
      correlationId: 'corr-1',
      notificationType: 'drift_detected',
      recipientIds: ['owner-1'],
      changeId: 'chg-1',
    });
    expect(result.ok && result.value.created.map((item) => item.channel)).toEqual(['in_app']);
    expect(harness.emails).toHaveLength(0);
  });

  it('records one notification per channel for a both-preference user and queues email', async () => {
    seedChange(harness.raw);
    await harness.service.savePreference({
      cloudId: CLOUD,
      userId: 'owner-1',
      correlationId: 'corr-1',
      channel: 'both',
    });
    const result = await harness.service.notifyEvent({
      cloudId: CLOUD,
      correlationId: 'corr-1',
      notificationType: 'approval_decision',
      recipientIds: ['owner-1'],
      changeId: 'chg-1',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.created.map((item) => item.channel).sort()).toEqual(['email', 'in_app']);
    expect(harness.emails).toHaveLength(1);
    expect(harness.emails[0]?.changeKey).toBe('ENG-101');
  });

  it('suppresses a duplicate for the same recipient, item, and channel within 24 hours', async () => {
    seedChange(harness.raw);
    seedArtifact(harness.raw, null);
    const input = {
      cloudId: CLOUD,
      correlationId: 'corr-1',
      notificationType: 'drift_detected' as const,
      recipientIds: ['owner-1'],
      changeId: 'chg-1',
      artifactId: 'art-1',
    };
    const first = await harness.service.notifyEvent(input);
    const second = await harness.service.notifyEvent(input);
    expect(first.ok && first.value.created).toHaveLength(1);
    expect(second.ok && second.value.created).toHaveLength(0);
    expect(second.ok && second.value.suppressed).toBe(1);

    harness.advance(NOTIFICATION_DEFAULTS.deduplicationWindowMs + 1);
    const third = await harness.service.notifyEvent(input);
    expect(third.ok && third.value.created).toHaveLength(1);
  });

  it('records an email failure and retries the same notification later', async () => {
    seedChange(harness.raw);
    await harness.service.savePreference({
      cloudId: CLOUD,
      userId: 'owner-1',
      correlationId: 'corr-1',
      channel: 'email',
    });
    harness.failEmailFor('owner-1', true);
    const first = await harness.service.notifyEvent({
      cloudId: CLOUD,
      correlationId: 'corr-1',
      notificationType: 'scan_complete',
      recipientIds: ['owner-1'],
      changeId: 'chg-1',
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.created[0]).toMatchObject({
      deliveryStatus: 'failed',
      attemptCount: 1,
      failureReason: 'Email delivery failed.',
    });
    expect(first.value.created[0]?.nextRetryAt).toBeDefined();

    // A retry does not create a second notification row.
    harness.failEmailFor('owner-1', false);
    harness.advance(16 * 60 * 1000);
    const run = await harness.service.runScheduledChecks({
      cloudId: CLOUD,
      correlationId: 'corr-2',
    });
    expect(run.ok && run.value.retriesAttempted).toBe(1);
    const retryRun = await harness.service.runScheduledChecks({
      cloudId: CLOUD,
      correlationId: 'corr-3',
    });
    expect(retryRun.ok && retryRun.value.retriesAttempted).toBe(0);
    const list = await harness.service.listNotifications({
      cloudId: CLOUD,
      recipientId: 'owner-1',
      correlationId: 'corr-4',
    });
    expect(list.ok && list.value.total).toBe(1);
    expect(list.ok && list.value.items[0]?.deliveryStatus).toBe('delivered');
  });

  it('escalates an inactive recipient to the configured notification recipients', async () => {
    seedChange(harness.raw);
    harness.setActive('owner-1', false);
    const result = await harness.service.notifyEvent({
      cloudId: CLOUD,
      correlationId: 'corr-1',
      notificationType: 'drift_detected',
      recipientIds: ['owner-1'],
      changeId: 'chg-1',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.escalatedRecipients).toEqual(['owner-1']);
    expect(result.value.created[0]?.recipientId).toBe('qm-1');
  });

  it('suppresses delivery when the recipient lost access to the change', async () => {
    seedChange(harness.raw);
    harness.setAccess('owner-1', 'ENG-101', false);
    const result = await harness.service.notifyEvent({
      cloudId: CLOUD,
      correlationId: 'corr-1',
      notificationType: 'drift_detected',
      recipientIds: ['owner-1'],
      changeId: 'chg-1',
    });
    expect(result.ok && result.value.created).toHaveLength(0);
    expect(result.ok && result.value.suppressed).toBe(1);
    const list = await harness.service.listNotifications({
      cloudId: CLOUD,
      recipientId: 'owner-1',
      correlationId: 'corr-2',
    });
    expect(list.ok && list.value.total).toBe(0);
  });

  it('marks an in-app notification read only for its recipient', async () => {
    seedChange(harness.raw);
    const created = await harness.service.notifyEvent({
      cloudId: CLOUD,
      correlationId: 'corr-1',
      notificationType: 'scan_complete',
      recipientIds: ['owner-1'],
      changeId: 'chg-1',
    });
    const id = created.ok ? created.value.created[0]?.id : undefined;
    expect(id).toBeDefined();
    const other = await harness.service.markRead({
      cloudId: CLOUD,
      recipientId: 'someone-else',
      correlationId: 'corr-2',
      notificationIds: [id as string],
    });
    expect(other.ok && other.value.updated).toBe(0);

    const read = await harness.service.markRead({
      cloudId: CLOUD,
      recipientId: 'owner-1',
      correlationId: 'corr-3',
      notificationIds: [id as string],
    });
    expect(read.ok && read.value.updated).toBe(1);
    const list = await harness.service.listNotifications({
      cloudId: CLOUD,
      recipientId: 'owner-1',
      correlationId: 'corr-4',
    });
    expect(list.ok && list.value.unreadCount).toBe(0);
    expect(list.ok && list.value.items[0]?.readAt).toBeDefined();
  });

  it('reminds an artifact owner two days before the disposition due date', async () => {
    seedChange(harness.raw);
    seedArtifact(harness.raw, '2026-12-06T09:00:00.000Z');
    const run = await harness.service.runScheduledChecks({
      cloudId: CLOUD,
      correlationId: 'corr-1',
    });
    expect(run.ok).toBe(true);
    const list = await harness.service.listNotifications({
      cloudId: CLOUD,
      recipientId: 'artifact-owner',
      correlationId: 'corr-2',
    });
    expect(list.ok && list.value.items[0]).toMatchObject({
      notificationType: 'disposition_reminder',
      artifactId: 'art-1',
      changeId: 'chg-1',
    });
    expect(list.ok && list.value.items[0]?.createdAt).toBe(NOW);
  });

  it('notifies the change owner and quality manager three days after a disposition is overdue', async () => {
    seedChange(harness.raw);
    seedArtifact(harness.raw, '2026-11-30T09:00:00.000Z');
    const run = await harness.service.runScheduledChecks({
      cloudId: CLOUD,
      correlationId: 'corr-1',
    });
    expect(run.ok).toBe(true);
    const ownerList = await harness.service.listNotifications({
      cloudId: CLOUD,
      recipientId: 'owner-1',
      correlationId: 'corr-2',
    });
    const qualityList = await harness.service.listNotifications({
      cloudId: CLOUD,
      recipientId: 'qm-1',
      correlationId: 'corr-3',
    });
    expect(ownerList.ok && ownerList.value.items[0]?.notificationType).toBe('disposition_overdue');
    expect(qualityList.ok && qualityList.value.items[0]?.notificationType).toBe(
      'disposition_overdue',
    );
  });

  it('sends a watchlist alert for a certification inside the warning window', async () => {
    seedCertification(harness.raw);
    const run = await harness.service.runScheduledChecks({
      cloudId: CLOUD,
      correlationId: 'corr-1',
    });
    expect(run.ok).toBe(true);
    const list = await harness.service.listNotifications({
      cloudId: CLOUD,
      recipientId: 'qm-1',
      correlationId: 'corr-2',
    });
    expect(list.ok && list.value.items[0]).toMatchObject({
      notificationType: 'certification_expiring',
      certificationId: 'cert-1',
    });
  });

  it('requests approval from the role assignees when a packet is issued', async () => {
    seedChange(harness.raw);
    seedPacket(harness.raw);
    const run = await harness.service.runScheduledChecks({
      cloudId: CLOUD,
      correlationId: 'corr-1',
    });
    expect(run.ok).toBe(true);
    const list = await harness.service.listNotifications({
      cloudId: CLOUD,
      recipientId: 'qm-1',
      correlationId: 'corr-2',
    });
    expect(list.ok && list.value.items[0]).toMatchObject({
      notificationType: 'approval_request',
      packetId: 'pkt-1',
      changeId: 'chg-1',
    });
  });

  it('creates nothing when a scheduled sweep finds no work', async () => {
    seedChange(harness.raw);
    const run = await harness.service.runScheduledChecks({
      cloudId: CLOUD,
      correlationId: 'corr-1',
    });
    expect(run.ok).toBe(true);
    if (!run.ok) return;
    expect(run.value.notificationsCreated).toBe(0);
    const list = await harness.service.listNotifications({
      cloudId: CLOUD,
      recipientId: 'owner-1',
      correlationId: 'corr-2',
    });
    expect(list.ok && list.value.total).toBe(0);
  });

  it('does not read another installation’s notifications', async () => {
    seedChange(harness.raw);
    await harness.service.notifyEvent({
      cloudId: CLOUD,
      correlationId: 'corr-1',
      notificationType: 'scan_complete',
      recipientIds: ['owner-1'],
      changeId: 'chg-1',
    });
    const list = await harness.service.listNotifications({
      cloudId: 'cloud-2',
      recipientId: 'owner-1',
      correlationId: 'corr-2',
    });
    expect(list.ok && list.value.total).toBe(0);
  });
});
