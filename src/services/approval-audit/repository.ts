/**
 * Forge SQL repository for `approval_record` and `audit_event` persistence (`FEAT-005`, `NFR-020`, `NFR-021`, `NFR-024`).
 * Every statement uses parameterized bindings, closed column allowlists, and `cloud_id` scoping.
 * Neither `approval_record` nor `audit_event` exposes any UPDATE or DELETE mutator.
 */

import type {
  ApprovalDecision,
  ApprovalRecord,
  ApprovalRole,
  AuditAction,
  AuditEvent,
  AuditTargetType,
  SqlDatabase,
  SqlExecutor,
  SqlParameter,
} from './types';

export const APPROVAL_RECORD_COLUMNS = [
  'cloud_id',
  'id',
  'change_id',
  'packet_id',
  'approver_id',
  'role',
  'decision',
  'comment',
  'decided_at',
  'packet_version',
  'created_at',
] as const;

export const AUDIT_EVENT_COLUMNS = [
  'cloud_id',
  'id',
  'change_id',
  'actor_id',
  'action',
  'target_type',
  'target_id',
  'before_value',
  'after_value',
  'reason',
  'correlation_id',
  'occurred_at',
] as const;

interface ApprovalRow {
  cloud_id: string;
  id: string;
  change_id: string;
  packet_id: string | null;
  approver_id: string;
  role: ApprovalRole;
  decision: ApprovalDecision;
  comment: string | null;
  decided_at: string;
  packet_version: number;
  created_at: string;
}

interface AuditEventRow {
  cloud_id: string;
  id: string;
  change_id: string | null;
  actor_id: string;
  action: AuditAction;
  target_type: AuditTargetType;
  target_id: string;
  before_value: string | null;
  after_value: string | null;
  reason: string | null;
  correlation_id: string;
  occurred_at: string;
}

function mapApprovalRow(row: ApprovalRow): ApprovalRecord {
  return {
    id: row.id,
    changeId: row.change_id,
    ...(row.packet_id !== null ? { packetId: row.packet_id } : {}),
    approverId: row.approver_id,
    role: row.role,
    decision: row.decision,
    ...(row.comment !== null ? { comment: row.comment } : {}),
    decidedAt: row.decided_at,
    packetVersion: row.packet_version,
    createdAt: row.created_at,
  };
}

function mapAuditEventRow(row: AuditEventRow): AuditEvent {
  return {
    id: row.id,
    ...(row.change_id !== null ? { changeId: row.change_id } : {}),
    actorId: row.actor_id,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    ...(row.before_value !== null ? { beforeValue: row.before_value } : {}),
    ...(row.after_value !== null ? { afterValue: row.after_value } : {}),
    ...(row.reason !== null ? { reason: row.reason } : {}),
    correlationId: row.correlation_id,
    occurredAt: row.occurred_at,
  };
}

export interface AuditEventFilter {
  cloudId: string;
  changeId?: string;
  actorId?: string;
  action?: AuditAction;
  targetType?: AuditTargetType;
  targetId?: string;
  fromOccurredAt?: string;
  toOccurredAt?: string;
  search?: string;
}

function buildAuditWhereClause(filter: AuditEventFilter): {
  whereSql: string;
  params: SqlParameter[];
} {
  const clauses: string[] = ['cloud_id = ?'];
  const params: SqlParameter[] = [filter.cloudId];

  if (filter.changeId !== undefined) {
    clauses.push('change_id = ?');
    params.push(filter.changeId);
  }
  if (filter.actorId !== undefined) {
    clauses.push('actor_id = ?');
    params.push(filter.actorId);
  }
  if (filter.action !== undefined) {
    clauses.push('action = ?');
    params.push(filter.action);
  }
  if (filter.targetType !== undefined) {
    clauses.push('target_type = ?');
    params.push(filter.targetType);
  }
  if (filter.targetId !== undefined) {
    clauses.push('target_id = ?');
    params.push(filter.targetId);
  }
  if (filter.fromOccurredAt !== undefined) {
    clauses.push('occurred_at >= ?');
    params.push(filter.fromOccurredAt);
  }
  if (filter.toOccurredAt !== undefined) {
    clauses.push('occurred_at <= ?');
    params.push(filter.toOccurredAt);
  }
  if (filter.search !== undefined && filter.search.trim().length > 0) {
    const pattern = `%${filter.search.trim()}%`;
    clauses.push(
      "(target_id LIKE ? OR correlation_id LIKE ? OR COALESCE(reason, '') LIKE ? OR action LIKE ?)",
    );
    params.push(pattern, pattern, pattern, pattern);
  }

  return {
    whereSql: clauses.join(' AND '),
    params,
  };
}

export interface ApprovalAuditRepository {
  findApprovalById(
    cloudId: string,
    approvalId: string,
    executor?: SqlExecutor,
  ): Promise<ApprovalRecord | null>;
  findApprovalByKey(
    params: {
      cloudId: string;
      changeId: string;
      packetVersion: number;
      approverId: string;
      role: ApprovalRole;
    },
    executor?: SqlExecutor,
  ): Promise<ApprovalRecord | null>;
  listApprovals(
    params: {
      cloudId: string;
      changeId: string;
      packetId?: string;
      packetVersion?: number;
    },
    executor?: SqlExecutor,
  ): Promise<ApprovalRecord[]>;
  insertApproval(cloudId: string, record: ApprovalRecord, executor?: SqlExecutor): Promise<void>;
  returnChangeToInReview(
    cloudId: string,
    changeId: string,
    updatedAt: string,
    executor: SqlExecutor,
  ): Promise<void>;
  markChangeApproved(
    cloudId: string,
    changeId: string,
    updatedAt: string,
    executor: SqlExecutor,
  ): Promise<void>;
  getPacketRequiredRoles(
    cloudId: string,
    changeId: string,
    packetVersion: number,
    executor: SqlExecutor,
  ): Promise<Array<{ role: string; required: boolean; assigneeId?: string }>>;
  insertAuditEvent(cloudId: string, event: AuditEvent, executor?: SqlExecutor): Promise<void>;
  queryAuditEvents(
    filter: AuditEventFilter,
    pagination: { limit: number; offset: number },
    executor?: SqlExecutor,
  ): Promise<{ items: AuditEvent[]; total: number }>;
  listAllAuditEventsForExport(
    filter: AuditEventFilter,
    maxRows: number,
    executor?: SqlExecutor,
  ): Promise<AuditEvent[]>;
}

export function createApprovalAuditRepository(db: SqlDatabase): ApprovalAuditRepository {
  const approvalCols = APPROVAL_RECORD_COLUMNS.join(', ');
  const auditCols = AUDIT_EVENT_COLUMNS.join(', ');

  return {
    async findApprovalById(cloudId, approvalId, executor = db) {
      const result = await executor.query<ApprovalRow>(
        `SELECT ${approvalCols} FROM approval_record WHERE cloud_id = ? AND id = ? LIMIT 1`,
        [cloudId, approvalId],
      );
      return result.rows[0] ? mapApprovalRow(result.rows[0]) : null;
    },

    async findApprovalByKey({ cloudId, changeId, packetVersion, approverId, role }, executor = db) {
      const result = await executor.query<ApprovalRow>(
        `SELECT ${approvalCols}
         FROM approval_record
         WHERE cloud_id = ? AND change_id = ? AND packet_version = ? AND approver_id = ? AND role = ?
         LIMIT 1`,
        [cloudId, changeId, packetVersion, approverId, role],
      );
      return result.rows[0] ? mapApprovalRow(result.rows[0]) : null;
    },

    async listApprovals({ cloudId, changeId, packetId, packetVersion }, executor = db) {
      const clauses = ['cloud_id = ?', 'change_id = ?'];
      const params: SqlParameter[] = [cloudId, changeId];

      if (packetId !== undefined) {
        clauses.push('packet_id = ?');
        params.push(packetId);
      }
      if (packetVersion !== undefined) {
        clauses.push('packet_version = ?');
        params.push(packetVersion);
      }

      const result = await executor.query<ApprovalRow>(
        `SELECT ${approvalCols}
         FROM approval_record
         WHERE ${clauses.join(' AND ')}
         ORDER BY packet_version DESC, decided_at ASC, id ASC`,
        params,
      );
      return result.rows.map(mapApprovalRow);
    },

    async insertApproval(cloudId, record, executor = db) {
      await executor.execute(
        `INSERT INTO approval_record (${approvalCols})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          cloudId,
          record.id,
          record.changeId,
          record.packetId ?? null,
          record.approverId,
          record.role,
          record.decision,
          record.comment ?? null,
          record.decidedAt,
          record.packetVersion,
          record.createdAt,
        ],
      );
    },

    async returnChangeToInReview(cloudId, changeId, updatedAt, executor) {
      await executor.execute(
        `UPDATE change_record
         SET status = ?, disposition = ?, updated_at = ?
         WHERE cloud_id = ? AND id = ?`,
        ['in_review', 'rejected', updatedAt, cloudId, changeId],
      );
    },

    async markChangeApproved(cloudId: string, changeId: string, updatedAt: string, executor: SqlExecutor) {
      await executor.execute(
        `UPDATE change_record
         SET status = ?, disposition = ?, updated_at = ?
         WHERE cloud_id = ? AND id = ?`,
        ['approved', 'approved', updatedAt, cloudId, changeId],
      );
    },

    async getPacketRequiredRoles(
      cloudId: string,
      changeId: string,
      packetVersion: number,
      executor: SqlExecutor,
    ): Promise<Array<{ role: string; required: boolean; assigneeId?: string }>> {
      const res = await executor.query<{ required_roles: string | null }>(
        `SELECT required_roles FROM packet WHERE cloud_id = ? AND change_id = ? AND version = ? LIMIT 1`,
        [cloudId, changeId, packetVersion],
      );
      const raw = res.rows[0]?.required_roles;
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw) as unknown;
        return Array.isArray(parsed)
          ? (parsed as Array<{ role: string; required: boolean; assigneeId?: string }>)
          : [];
      } catch {
        return [];
      }
    },

    async insertAuditEvent(cloudId, event, executor = db) {
      await executor.execute(
        `INSERT INTO audit_event (${auditCols})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          cloudId,
          event.id,
          event.changeId ?? null,
          event.actorId,
          event.action,
          event.targetType,
          event.targetId,
          event.beforeValue ?? null,
          event.afterValue ?? null,
          event.reason ?? null,
          event.correlationId,
          event.occurredAt,
        ],
      );
    },

    async queryAuditEvents(filter, pagination, executor = db) {
      const { whereSql, params } = buildAuditWhereClause(filter);

      const countRes = await executor.query<{ total: number }>(
        `SELECT COUNT(*) AS total FROM audit_event WHERE ${whereSql}`,
        params,
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const safeLimit = Math.max(1, Math.min(1000, Math.trunc(pagination.limit)));
      const safeOffset = Math.max(0, Math.trunc(pagination.offset));
      const rowsRes = await executor.query<AuditEventRow>(
        `SELECT ${auditCols}
         FROM audit_event
         WHERE ${whereSql}
         ORDER BY occurred_at DESC, id DESC
         LIMIT ${safeLimit} OFFSET ${safeOffset}`,
        params,
      );

      return {
        items: rowsRes.rows.map(mapAuditEventRow),
        total,
      };
    },

    async listAllAuditEventsForExport(filter, maxRows, executor = db) {
      const { whereSql, params } = buildAuditWhereClause(filter);
      const safeLimit = Math.max(1, Math.min(50000, Math.trunc(maxRows)));
      const rowsRes = await executor.query<AuditEventRow>(
        `SELECT ${auditCols}
         FROM audit_event
         WHERE ${whereSql}
         ORDER BY occurred_at DESC, id DESC
         LIMIT ${safeLimit}`,
        params,
      );
      return rowsRes.rows.map(mapAuditEventRow);
    },
  };
}
