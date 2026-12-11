import { NotificationPreferenceSchema } from './schemas';
import type {
  DeliveryStatus,
  DueDisposition,
  ExpiringCertification,
  IssuedPacket,
  Notification,
  NotificationChannel,
  NotificationPreference,
  NotificationReference,
  NotificationType,
  PreferenceChannel,
  SqlDatabase,
  SqlExecutor,
} from './types';

/**
 * Forge SQL repository for Notification and NotificationPreference
 * (migrations/0003_notifications_and_disposition_due.sql). Every statement is
 * scoped by cloud_id so a row can never cross installations (NFR-024).
 */
export interface NotificationRow {
  cloud_id: string;
  id: string;
  recipient_id: string;
  notification_type: string;
  channel: string;
  change_id: string | null;
  artifact_id: string | null;
  certification_id: string | null;
  packet_id: string | null;
  approval_id: string | null;
  deduplication_key: string;
  delivery_status: string;
  attempt_count: number;
  last_attempt_at: string | null;
  next_retry_at: string | null;
  failure_reason: string | null;
  read_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PreferenceRow {
  id: string;
  user_id: string;
  channel: string;
  created_at: string;
  updated_at: string;
}

function optional(value: string | null): string | undefined {
  return value === null ? undefined : value;
}

export function mapNotificationRow(row: NotificationRow): Notification {
  return {
    id: row.id,
    recipientId: row.recipient_id,
    notificationType: row.notification_type as NotificationType,
    channel: row.channel as NotificationChannel,
    ...(row.change_id ? { changeId: row.change_id } : {}),
    ...(row.artifact_id ? { artifactId: row.artifact_id } : {}),
    ...(row.certification_id ? { certificationId: row.certification_id } : {}),
    ...(row.packet_id ? { packetId: row.packet_id } : {}),
    ...(row.approval_id ? { approvalId: row.approval_id } : {}),
    deduplicationKey: row.deduplication_key,
    deliveryStatus: row.delivery_status as DeliveryStatus,
    attemptCount: Number(row.attempt_count),
    ...(optional(row.last_attempt_at) ? { lastAttemptAt: row.last_attempt_at as string } : {}),
    ...(optional(row.next_retry_at) ? { nextRetryAt: row.next_retry_at as string } : {}),
    ...(optional(row.failure_reason) ? { failureReason: row.failure_reason as string } : {}),
    ...(optional(row.read_at) ? { readAt: row.read_at as string } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPreferenceRow(row: PreferenceRow): NotificationPreference {
  return NotificationPreferenceSchema.parse({
    id: row.id,
    userId: row.user_id,
    channel: row.channel as PreferenceChannel,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

const NOTIFICATION_COLUMNS = [
  'id',
  'recipient_id',
  'notification_type',
  'channel',
  'change_id',
  'artifact_id',
  'certification_id',
  'packet_id',
  'approval_id',
  'deduplication_key',
  'delivery_status',
  'attempt_count',
  'last_attempt_at',
  'next_retry_at',
  'failure_reason',
  'read_at',
  'created_at',
  'updated_at',
].join(', ');

export interface CreateNotificationRecord {
  cloudId: string;
  id: string;
  recipientId: string;
  notificationType: NotificationType;
  channel: NotificationChannel;
  changeId?: string;
  artifactId?: string;
  certificationId?: string;
  packetId?: string;
  approvalId?: string;
  deduplicationKey: string;
  deliveryStatus: DeliveryStatus;
  attemptCount: number;
  nowIso: string;
  nextRetryAt?: string;
}

export interface DeliveryUpdate {
  cloudId: string;
  id: string;
  deliveryStatus: DeliveryStatus;
  attemptCount: number;
  lastAttemptAt: string;
  nextRetryAt?: string;
  failureReason?: string;
  nowIso: string;
}

export interface NotificationRepository {
  findPreference(cloudId: string, userId: string): Promise<NotificationPreference | null>;
  savePreference(params: {
    cloudId: string;
    userId: string;
    channel: PreferenceChannel;
    nowIso: string;
    generateId: () => string;
  }): Promise<NotificationPreference>;
  createIfNotDuplicate(
    params: CreateNotificationRecord & { windowStartIso: string },
  ): Promise<Notification | null>;
  listNotifications(params: {
    cloudId: string;
    recipientId: string;
    unreadOnly: boolean;
    limit: number;
    offset: number;
  }): Promise<{ items: Notification[]; total: number; unreadCount: number }>;
  markRead(params: {
    cloudId: string;
    recipientId: string;
    notificationIds: string[];
    nowIso: string;
  }): Promise<number>;
  listDueEmailRetries(cloudId: string, nowIso: string, limit: number): Promise<Notification[]>;
  updateDelivery(update: DeliveryUpdate): Promise<void>;
  listDueDispositions(cloudId: string, fromIso: string, toIso: string): Promise<DueDisposition[]>;
  listOverdueDispositions(cloudId: string, beforeIso: string): Promise<DueDisposition[]>;
  listExpiringCertifications(
    cloudId: string,
    fromDate: string,
    toDate: string,
  ): Promise<ExpiringCertification[]>;
  listIssuedPackets(cloudId: string): Promise<IssuedPacket[]>;
  getChangeContext(
    cloudId: string,
    changeId: string,
  ): Promise<{ jiraIssueKey: string; ownerId: string } | null>;
  getDeliveryIssueKey(
    cloudId: string,
    reference: NotificationReference,
  ): Promise<string | undefined>;
}

const FIND_PREFERENCE_SQL = `SELECT id, user_id, channel, created_at, updated_at
  FROM notification_preference WHERE cloud_id = ? AND user_id = ? LIMIT 1`;

const INSERT_PREFERENCE_SQL = `INSERT INTO notification_preference
  (cloud_id, id, user_id, channel, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`;

const UPDATE_PREFERENCE_SQL = `UPDATE notification_preference SET channel = ?, updated_at = ?
  WHERE cloud_id = ? AND id = ?`;

const DUPLICATE_SQL = `SELECT ${NOTIFICATION_COLUMNS} FROM notification
  WHERE cloud_id = ? AND recipient_id = ? AND deduplication_key = ? AND channel = ?
    AND created_at >= ? LIMIT 1`;

const INSERT_NOTIFICATION_SQL = `INSERT INTO notification
  (cloud_id, id, recipient_id, notification_type, channel, change_id, artifact_id,
   certification_id, packet_id, approval_id, deduplication_key, delivery_status,
   attempt_count, next_retry_at, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

const LIST_SQL_BASE = `SELECT ${NOTIFICATION_COLUMNS} FROM notification
  WHERE cloud_id = ? AND recipient_id = ?`;

const MARK_READ_SQL = `UPDATE notification SET read_at = ?, updated_at = ?
  WHERE cloud_id = ? AND recipient_id = ? AND read_at IS NULL AND id = ?`;

const DUE_RETRIES_SQL_BASE = `SELECT ${NOTIFICATION_COLUMNS} FROM notification
  WHERE cloud_id = ? AND channel = 'email' AND delivery_status IN ('queued', 'failed')
    AND next_retry_at IS NOT NULL AND next_retry_at <= ?
  ORDER BY next_retry_at ASC`;

const UPDATE_DELIVERY_SQL = `UPDATE notification SET delivery_status = ?, attempt_count = ?,
  last_attempt_at = ?, next_retry_at = ?, failure_reason = ?, updated_at = ?
  WHERE cloud_id = ? AND id = ?`;

const DUE_DISPOSITIONS_SQL = `SELECT a.id AS artifact_id, a.change_id, a.owner_id AS artifact_owner_id,
    c.owner_id AS change_owner_id, c.jira_issue_key, a.disposition_due_at
  FROM impact_artifact a
  JOIN change_record c ON c.cloud_id = a.cloud_id AND c.id = a.change_id
  WHERE a.cloud_id = ? AND a.disposition_due_at IS NOT NULL AND a.evidence_url IS NULL
    AND a.disposition IN ('unknown', 'deferred', 'affected')
    AND a.disposition_due_at >= ? AND a.disposition_due_at <= ?
  ORDER BY a.disposition_due_at ASC LIMIT 500`;

const OVERDUE_DISPOSITIONS_SQL = `SELECT a.id AS artifact_id, a.change_id, a.owner_id AS artifact_owner_id,
    c.owner_id AS change_owner_id, c.jira_issue_key, a.disposition_due_at
  FROM impact_artifact a
  JOIN change_record c ON c.cloud_id = a.cloud_id AND c.id = a.change_id
  WHERE a.cloud_id = ? AND a.disposition_due_at IS NOT NULL AND a.evidence_url IS NULL
    AND a.disposition IN ('unknown', 'deferred', 'affected')
    AND a.disposition_due_at <= ?
  ORDER BY a.disposition_due_at ASC LIMIT 500`;

const EXPIRING_CERTIFICATIONS_SQL = `SELECT id, certificate_number, expires_at
  FROM certification_record
  WHERE cloud_id = ? AND status IN ('valid', 'expiring') AND verified_at IS NOT NULL
    AND expires_at >= ? AND expires_at <= ?
  ORDER BY expires_at ASC LIMIT 500`;

const ISSUED_PACKETS_SQL = `SELECT p.id AS packet_id, p.change_id, p.required_roles,
    c.jira_issue_key
  FROM packet p
  JOIN change_record c ON c.cloud_id = p.cloud_id AND c.id = p.change_id
  WHERE p.cloud_id = ? AND p.status = 'issued'
  ORDER BY p.approval_due_at ASC LIMIT 500`;

const CHANGE_CONTEXT_SQL = `SELECT jira_issue_key, owner_id FROM change_record
  WHERE cloud_id = ? AND id = ? LIMIT 1`;

const CERT_ISSUE_KEY_SQL = `SELECT p.jira_issue_key AS issue_key
  FROM certification_record cert
  JOIN part_record p ON p.cloud_id = cert.cloud_id AND p.id = cert.part_id
  WHERE cert.cloud_id = ? AND cert.id = ? AND p.jira_issue_key IS NOT NULL LIMIT 1`;

const ARTIFACT_ISSUE_KEY_SQL = `SELECT c.jira_issue_key AS issue_key
  FROM impact_artifact a
  JOIN change_record c ON c.cloud_id = a.cloud_id AND c.id = a.change_id
  WHERE a.cloud_id = ? AND a.id = ? LIMIT 1`;

const PACKET_ISSUE_KEY_SQL = `SELECT c.jira_issue_key AS issue_key
  FROM packet p
  JOIN change_record c ON c.cloud_id = p.cloud_id AND c.id = p.change_id
  WHERE p.cloud_id = ? AND p.id = ? LIMIT 1`;

interface DueDispositionRow {
  artifact_id: string;
  change_id: string;
  artifact_owner_id: string | null;
  change_owner_id: string;
  jira_issue_key: string;
  disposition_due_at: string;
}

interface ExpiringCertificationRow {
  id: string;
  certificate_number: string;
  expires_at: string;
}

interface IssuedPacketRow {
  packet_id: string;
  change_id: string;
  required_roles: string | null;
  jira_issue_key: string;
}

function parseRoles(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string')
      : [];
  } catch {
    return [];
  }
}

export function createNotificationRepository(db: SqlDatabase): NotificationRepository {
  return {
    async findPreference(cloudId, userId) {
      const result = await db.query<PreferenceRow>(FIND_PREFERENCE_SQL, [cloudId, userId]);
      const row = result.rows[0];
      return row ? mapPreferenceRow(row) : null;
    },

    async savePreference({ cloudId, userId, channel, nowIso, generateId }) {
      return db.withTransaction(async (tx: SqlExecutor) => {
        const existingResult = await tx.query<PreferenceRow>(FIND_PREFERENCE_SQL, [
          cloudId,
          userId,
        ]);
        const existing = existingResult.rows[0];
        if (existing) {
          await tx.execute(UPDATE_PREFERENCE_SQL, [channel, nowIso, cloudId, existing.id]);
          return mapPreferenceRow({ ...existing, channel, updated_at: nowIso });
        }
        const id = generateId();
        await tx.execute(INSERT_PREFERENCE_SQL, [cloudId, id, userId, channel, nowIso, nowIso]);
        return mapPreferenceRow({
          id,
          user_id: userId,
          channel,
          created_at: nowIso,
          updated_at: nowIso,
        });
      });
    },

    async createIfNotDuplicate(params) {
      return db.withTransaction(async (tx: SqlExecutor) => {
        const duplicate = await tx.query<NotificationRow>(DUPLICATE_SQL, [
          params.cloudId,
          params.recipientId,
          params.deduplicationKey,
          params.channel,
          params.windowStartIso,
        ]);
        if (duplicate.rows.length > 0) {
          return null;
        }

        await tx.execute(INSERT_NOTIFICATION_SQL, [
          params.cloudId,
          params.id,
          params.recipientId,
          params.notificationType,
          params.channel,
          params.changeId ?? null,
          params.artifactId ?? null,
          params.certificationId ?? null,
          params.packetId ?? null,
          params.approvalId ?? null,
          params.deduplicationKey,
          params.deliveryStatus,
          params.attemptCount,
          params.nextRetryAt ?? null,
          params.nowIso,
          params.nowIso,
        ]);

        return {
          id: params.id,
          recipientId: params.recipientId,
          notificationType: params.notificationType,
          channel: params.channel,
          ...(params.changeId ? { changeId: params.changeId } : {}),
          ...(params.artifactId ? { artifactId: params.artifactId } : {}),
          ...(params.certificationId ? { certificationId: params.certificationId } : {}),
          ...(params.packetId ? { packetId: params.packetId } : {}),
          ...(params.approvalId ? { approvalId: params.approvalId } : {}),
          deduplicationKey: params.deduplicationKey,
          deliveryStatus: params.deliveryStatus,
          attemptCount: params.attemptCount,
          ...(params.nextRetryAt ? { nextRetryAt: params.nextRetryAt } : {}),
          createdAt: params.nowIso,
          updatedAt: params.nowIso,
        };
      });
    },

    async listNotifications({ cloudId, recipientId, unreadOnly, limit, offset }) {
      const filter = unreadOnly ? ' AND read_at IS NULL' : '';
      const safeLimit = Math.max(1, Math.min(1000, Math.trunc(limit)));
      const safeOffset = Math.max(0, Math.trunc(offset));
      const itemsResult = await db.query<NotificationRow>(
        `${LIST_SQL_BASE}${filter} ORDER BY created_at DESC, id DESC LIMIT ${safeLimit} OFFSET ${safeOffset}`,
        [cloudId, recipientId],
      );
      const totalResult = await db.query<{ total: number }>(
        `SELECT COUNT(*) AS total FROM notification WHERE cloud_id = ? AND recipient_id = ?${filter}`,
        [cloudId, recipientId],
      );
      const unreadResult = await db.query<{ total: number }>(
        `SELECT COUNT(*) AS total FROM notification
         WHERE cloud_id = ? AND recipient_id = ? AND read_at IS NULL`,
        [cloudId, recipientId],
      );
      return {
        items: itemsResult.rows.map(mapNotificationRow),
        total: Number(totalResult.rows[0]?.total ?? 0),
        unreadCount: Number(unreadResult.rows[0]?.total ?? 0),
      };
    },

    async markRead({ cloudId, recipientId, notificationIds, nowIso }) {
      return db.withTransaction(async (tx: SqlExecutor) => {
        let updated = 0;
        for (const notificationId of notificationIds) {
          const result = await tx.execute(MARK_READ_SQL, [
            nowIso,
            nowIso,
            cloudId,
            recipientId,
            notificationId,
          ]);
          updated += result.changes;
        }
        return updated;
      });
    },

    async listDueEmailRetries(cloudId, nowIso, limit) {
      const safeLimit = Math.max(1, Math.min(1000, Math.trunc(limit)));
      const result = await db.query<NotificationRow>(`${DUE_RETRIES_SQL_BASE} LIMIT ${safeLimit}`, [
        cloudId,
        nowIso,
      ]);
      return result.rows.map(mapNotificationRow);
    },

    async updateDelivery(update) {
      await db.execute(UPDATE_DELIVERY_SQL, [
        update.deliveryStatus,
        update.attemptCount,
        update.lastAttemptAt,
        update.nextRetryAt ?? null,
        update.failureReason ?? null,
        update.nowIso,
        update.cloudId,
        update.id,
      ]);
    },

    async listDueDispositions(cloudId, fromIso, toIso) {
      const result = await db.query<DueDispositionRow>(DUE_DISPOSITIONS_SQL, [
        cloudId,
        fromIso,
        toIso,
      ]);
      return result.rows.map((row) => ({
        artifactId: row.artifact_id,
        changeId: row.change_id,
        jiraIssueKey: row.jira_issue_key,
        ...(row.artifact_owner_id ? { artifactOwnerId: row.artifact_owner_id } : {}),
        changeOwnerId: row.change_owner_id,
        dispositionDueAt: row.disposition_due_at,
      }));
    },

    async listOverdueDispositions(cloudId, beforeIso) {
      const result = await db.query<DueDispositionRow>(OVERDUE_DISPOSITIONS_SQL, [
        cloudId,
        beforeIso,
      ]);
      return result.rows.map((row) => ({
        artifactId: row.artifact_id,
        changeId: row.change_id,
        jiraIssueKey: row.jira_issue_key,
        ...(row.artifact_owner_id ? { artifactOwnerId: row.artifact_owner_id } : {}),
        changeOwnerId: row.change_owner_id,
        dispositionDueAt: row.disposition_due_at,
      }));
    },

    async listExpiringCertifications(cloudId, fromDate, toDate) {
      const result = await db.query<ExpiringCertificationRow>(EXPIRING_CERTIFICATIONS_SQL, [
        cloudId,
        fromDate,
        toDate,
      ]);
      return result.rows.map((row) => ({
        certificationId: row.id,
        certificateNumber: row.certificate_number,
        expiresAt: row.expires_at,
      }));
    },

    async listIssuedPackets(cloudId) {
      const result = await db.query<IssuedPacketRow>(ISSUED_PACKETS_SQL, [cloudId]);
      return result.rows.map((row) => ({
        packetId: row.packet_id,
        changeId: row.change_id,
        jiraIssueKey: row.jira_issue_key,
        requiredRoles: parseRoles(row.required_roles),
      }));
    },

    async getChangeContext(cloudId, changeId) {
      const result = await db.query<{ jira_issue_key: string; owner_id: string }>(
        CHANGE_CONTEXT_SQL,
        [cloudId, changeId],
      );
      const row = result.rows[0];
      return row ? { jiraIssueKey: row.jira_issue_key, ownerId: row.owner_id } : null;
    },

    async getDeliveryIssueKey(cloudId, reference) {
      if (reference.changeId) {
        const changeResult = await db.query<{ jira_issue_key: string }>(CHANGE_CONTEXT_SQL, [
          cloudId,
          reference.changeId,
        ]);
        const changeRow = changeResult.rows[0];
        if (changeRow) return changeRow.jira_issue_key;
      }
      const candidates: Array<{ sql: string; id: string | undefined }> = [
        { sql: ARTIFACT_ISSUE_KEY_SQL, id: reference.artifactId },
        { sql: CERT_ISSUE_KEY_SQL, id: reference.certificationId },
        { sql: PACKET_ISSUE_KEY_SQL, id: reference.packetId },
      ];
      for (const candidate of candidates) {
        if (!candidate.id) continue;
        const result = await db.query<{ issue_key: string }>(candidate.sql, [
          cloudId,
          candidate.id,
        ]);
        const row = result.rows[0];
        if (row?.issue_key) return row.issue_key;
      }
      return undefined;
    },
  };
}
