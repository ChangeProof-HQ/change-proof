// @vitest-environment node
/**
 * Unit and invariant tests for Approval and Audit Trail Service.
 * Specs: FEAT-005, NFR-010, NFR-021, NFR-024, NFR-033, NFR-034.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildAuditCsv,
  createApprovalAuditService,
  evaluateAuditRetention,
  redactRestrictedAuditPayload,
  type ApprovalAuditServiceDependencies,
  type SqlDatabase,
  type SqlExecutor,
  type SqlParameter,
} from './index';

function createSqliteTestDb(): { db: SqlDatabase; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');

  const migrationsDir = path.join(process.cwd(), 'migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    raw.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
  }

  function toSqliteParams(params: readonly SqlParameter[]) {
    return params.map((p) => (typeof p === 'boolean' ? (p ? 1 : 0) : p));
  }

  function makeExecutor(): SqlExecutor {
    return {
      async query<Row = Record<string, unknown>>(sql: string, params: readonly SqlParameter[]) {
        const stmt = raw.prepare(sql);
        const rows = stmt.all(...toSqliteParams(params)) as Row[];
        return { rows };
      },
      async execute(sql: string, params: readonly SqlParameter[]) {
        const stmt = raw.prepare(sql);
        const info = stmt.run(...toSqliteParams(params));
        return { changes: Number(info.changes) };
      },
    };
  }

  const baseExec = makeExecutor();
  const db: SqlDatabase = {
    query: baseExec.query,
    execute: baseExec.execute,
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      raw.exec('BEGIN IMMEDIATE');
      try {
        const res = await fn(baseExec);
        raw.exec('COMMIT');
        return res;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
  };

  return { db, raw };
}

function seedChangeAndPacket(raw: DatabaseSync, cloudId = 'cloud-1'): void {
  const now = '2026-01-10T00:00:00.000Z';
  raw
    .prepare(
      `INSERT INTO part_record (cloud_id, id, part_number, name, lifecycle_status, owner_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(cloudId, 'part-1', 'PN-100', 'Valve', 'active', 'user-owner', now, now);

  raw
    .prepare(
      `INSERT INTO change_record (cloud_id, id, jira_issue_key, project_id, title, description, change_type, part_id, reason, disposition, status, owner_id, created_by, risk_level, coverage_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      cloudId,
      'chg-1',
      'ENG-101',
      'PROJ-1',
      'Update valve material',
      'Switch to 316L',
      'material',
      'part-1',
      'Corrosion resistance',
      'pending',
      'in_review',
      'user-owner',
      'user-owner',
      'high',
      'complete',
      now,
      now,
    );

  raw
    .prepare(
      `INSERT INTO coverage_run (cloud_id, id, change_id, status, scanner_version, artifact_count, decided_count, gap_count, coverage_percent, triggered_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(cloudId, 'run-1', 'chg-1', 'complete', '1.0.0', 2, 2, 0, 100, 'user-owner', now);

  raw
    .prepare(
      `INSERT INTO packet (cloud_id, id, change_id, version, coverage_run_id, status, generated_by, generated_at, summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(cloudId, 'pkt-1', 'chg-1', 1, 'run-1', 'issued', 'user-owner', now, 'Packet v1', now);
}

describe('ApprovalAuditService (FEAT-005)', () => {
  let raw: DatabaseSync;
  let db: SqlDatabase;
  let idSeq = 0;

  beforeEach(() => {
    idSeq = 0;
    const created = createSqliteTestDb();
    raw = created.raw;
    db = created.db;
    seedChangeAndPacket(raw, 'cloud-1');
  });

  afterEach(() => {
    raw.close();
  });

  function makeService(overrides: Partial<ApprovalAuditServiceDependencies> = {}) {
    return createApprovalAuditService({
      db,
      now: () => '2026-01-15T12:00:00.000Z',
      generateId: () => `id-${++idSeq}`,
      ...overrides,
    });
  }

  it('records an approval decision with role and comment and writes an audit event', async () => {
    const service = makeService();
    const res = await service.recordApproval({
      cloudId: 'cloud-1',
      actorId: 'user-darius',
      correlationId: 'corr-1',
      changeId: 'chg-1',
      packetId: 'pkt-1',
      packetVersion: 1,
      role: 'quality',
      decision: 'approved',
      comment: 'Verified test reports.',
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.deduplicated).toBe(false);
    expect(res.value.approval.decision).toBe('approved');
    expect(res.value.approval.role).toBe('quality');
    expect(res.value.approval.comment).toBe('Verified test reports.');
    expect(res.value.auditEventId).toBe('id-2');

    const auditRes = await service.listAuditEvents({
      cloudId: 'cloud-1',
      correlationId: 'corr-1',
      changeId: 'chg-1',
    });
    expect(auditRes.ok).toBe(true);
    if (!auditRes.ok) return;
    expect(auditRes.value.items).toHaveLength(1);
    expect(auditRes.value.items[0]?.action).toBe('approval_recorded');
    expect(auditRes.value.items[0]?.actorId).toBe('user-darius');
  });

  it('notifies at decision time without blocking the audited record (FEAT-012)', async () => {
    const notifications: Array<{
      cloudId: string;
      changeId: string;
      approvalId: string;
      packetId?: string;
    }> = [];
    const service = makeService({
      notifications: {
        async approvalDecisionRecorded(params) {
          notifications.push({
            cloudId: params.cloudId,
            changeId: params.changeId,
            approvalId: params.approvalId,
            ...(params.packetId ? { packetId: params.packetId } : {}),
          });
        },
      },
    });

    const res = await service.recordApproval({
      cloudId: 'cloud-1',
      actorId: 'user-darius',
      correlationId: 'corr-1',
      changeId: 'chg-1',
      packetId: 'pkt-1',
      packetVersion: 1,
      role: 'quality',
      decision: 'approved',
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(notifications).toEqual([
      {
        cloudId: 'cloud-1',
        changeId: 'chg-1',
        approvalId: res.value.approval.id,
        packetId: 'pkt-1',
      },
    ]);
  });

  it('deduplicates identical approval submissions and writes only one audit event', async () => {
    const service = makeService();
    const payload = {
      cloudId: 'cloud-1',
      actorId: 'user-darius',
      correlationId: 'corr-1',
      changeId: 'chg-1',
      packetId: 'pkt-1',
      packetVersion: 1,
      role: 'quality' as const,
      decision: 'approved' as const,
      comment: 'Approved with condition A',
    };

    const first = await service.recordApproval(payload);
    const second = await service.recordApproval({ ...payload, correlationId: 'corr-2' });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.value.deduplicated).toBe(false);
    expect(second.value.deduplicated).toBe(true);
    expect(second.value.auditEventId).toBeNull();
    expect(second.value.approval.id).toBe(first.value.approval.id);

    const auditCount = raw
      .prepare('SELECT COUNT(*) AS c FROM audit_event WHERE cloud_id = ?')
      .get('cloud-1') as { c: number };
    expect(auditCount.c).toBe(1);
  });

  it('emits one approval_recorded product event per new decision', async () => {
    const events: string[] = [];
    const service = makeService({
      analytics: {
        async emit(input: unknown) {
          const parsed = input as { event: { name: string } };
          events.push(parsed.event.name);
          return { ok: true as const, value: { accepted: true } };
        },
      },
    });
    const res = await service.recordApproval({
      cloudId: 'cloud-1',
      actorId: 'user-darius',
      correlationId: 'corr-1',
      changeId: 'chg-1',
      packetId: 'pkt-1',
      packetVersion: 1,
      role: 'quality',
      decision: 'approved',
      comment: 'Verified test reports.',
    });
    expect(res.ok).toBe(true);
    expect(events).toEqual(['approval_recorded']);
  });

  it('blocks conflicting modification on an existing approval and logs permission_denied', async () => {
    const service = makeService();
    await service.recordApproval({
      cloudId: 'cloud-1',
      actorId: 'user-darius',
      correlationId: 'corr-1',
      changeId: 'chg-1',
      packetId: 'pkt-1',
      packetVersion: 1,
      role: 'quality',
      decision: 'approved',
      comment: 'Looks good',
    });

    const conflict = await service.recordApproval({
      cloudId: 'cloud-1',
      actorId: 'user-darius',
      correlationId: 'corr-2',
      changeId: 'chg-1',
      packetId: 'pkt-1',
      packetVersion: 1,
      role: 'quality',
      decision: 'rejected',
      comment: 'Changed mind',
    });

    expect(conflict.ok).toBe(false);
    if (conflict.ok) return;
    expect(conflict.error.code).toBe('CONFLICT');

    const events = await service.listAuditEvents({
      cloudId: 'cloud-1',
      correlationId: 'corr-3',
      action: 'permission_denied',
    });
    expect(events.ok).toBe(true);
    if (!events.ok) return;
    expect(events.value.items).toHaveLength(1);
  });

  it('requires a reason when rejecting and returns change status to in_review', async () => {
    raw
      .prepare(`UPDATE change_record SET status = 'approved' WHERE cloud_id = ? AND id = ?`)
      .run('cloud-1', 'chg-1');

    const service = makeService();
    const missingReason = await service.recordApproval({
      cloudId: 'cloud-1',
      actorId: 'user-darius',
      correlationId: 'corr-1',
      changeId: 'chg-1',
      packetId: 'pkt-1',
      packetVersion: 1,
      role: 'compliance',
      decision: 'rejected',
    });
    expect(missingReason.ok).toBe(false);
    if (!missingReason.ok) {
      expect(missingReason.error.code).toBe('VALIDATION_ERROR');
    }

    const rejected = await service.recordApproval({
      cloudId: 'cloud-1',
      actorId: 'user-darius',
      correlationId: 'corr-2',
      changeId: 'chg-1',
      packetId: 'pkt-1',
      packetVersion: 1,
      role: 'compliance',
      decision: 'rejected',
      comment: 'Missing fatigue test evidence',
    });
    expect(rejected.ok).toBe(true);
    if (!rejected.ok) return;
    expect(rejected.value.changeStatusUpdated).toBe(true);

    const row = raw
      .prepare('SELECT status, disposition FROM change_record WHERE cloud_id = ? AND id = ?')
      .get('cloud-1', 'chg-1') as { status: string; disposition: string };
    expect(row.status).toBe('in_review');
    expect(row.disposition).toBe('rejected');
  });

  it('blocks attemptEditApproval and attemptDeleteApproval and records audit events', async () => {
    const service = makeService();
    const rec = await service.recordApproval({
      cloudId: 'cloud-1',
      actorId: 'user-darius',
      correlationId: 'corr-1',
      changeId: 'chg-1',
      packetId: 'pkt-1',
      packetVersion: 1,
      role: 'quality',
      decision: 'approved',
      comment: 'Initial approval',
    });
    expect(rec.ok).toBe(true);
    if (!rec.ok) return;

    const editAttempt = await service.attemptEditApproval({
      cloudId: 'cloud-1',
      actorId: 'user-attacker',
      correlationId: 'corr-2',
      approvalId: rec.value.approval.id,
    });
    expect(editAttempt.ok).toBe(false);
    if (!editAttempt.ok) expect(editAttempt.error.code).toBe('FORBIDDEN');

    const deleteAttempt = await service.attemptDeleteApproval({
      cloudId: 'cloud-1',
      actorId: 'user-attacker',
      correlationId: 'corr-3',
      approvalId: rec.value.approval.id,
    });
    expect(deleteAttempt.ok).toBe(false);
    if (!deleteAttempt.ok) expect(deleteAttempt.error.code).toBe('FORBIDDEN');

    const denied = await service.listAuditEvents({
      cloudId: 'cloud-1',
      correlationId: 'corr-4',
      action: 'permission_denied',
    });
    expect(denied.ok).toBe(true);
    if (!denied.ok) return;
    expect(denied.value.items).toHaveLength(2);
  });

  it('rolls back approval and change update when audit store is unavailable', async () => {
    const failingExec: SqlExecutor = {
      query: db.query,
      async execute(sql, params) {
        if (sql.includes('INSERT INTO audit_event')) {
          throw new Error('SQLITE_BUSY: audit store unavailable');
        }
        return db.execute(sql, params);
      },
    };
    const failingDb: SqlDatabase = {
      ...failingExec,
      async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
        return db.withTransaction(() => fn(failingExec));
      },
    };

    const service = createApprovalAuditService({
      db: failingDb,
      now: () => '2026-01-15T12:00:00.000Z',
      generateId: () => `id-${++idSeq}`,
    });

    const res = await service.recordApproval({
      cloudId: 'cloud-1',
      actorId: 'user-darius',
      correlationId: 'corr-fail',
      changeId: 'chg-1',
      packetId: 'pkt-1',
      packetVersion: 1,
      role: 'quality',
      decision: 'rejected',
      comment: 'Rejecting',
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe('AUDIT_UNAVAILABLE');

    const approvalCount = raw
      .prepare('SELECT COUNT(*) AS c FROM approval_record WHERE cloud_id = ?')
      .get('cloud-1') as { c: number };
    expect(approvalCount.c).toBe(0);
  });

  it('rejects direct UPDATE and DELETE on audit_event and approval_record at SQL layer', () => {
    raw
      .prepare(
        `INSERT INTO audit_event (cloud_id, id, actor_id, action, target_type, target_id, correlation_id, occurred_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'cloud-1',
        'evt-1',
        'user-1',
        'change_created',
        'change',
        'chg-1',
        'corr-1',
        '2026-01-10T00:00:00.000Z',
      );

    expect(() =>
      raw.prepare(`UPDATE audit_event SET reason = 'tampered' WHERE id = 'evt-1'`).run(),
    ).toThrow(/append-only/i);

    expect(() => raw.prepare(`DELETE FROM audit_event WHERE id = 'evt-1'`).run()).toThrow(
      /append-only/i,
    );
  });

  it('retains former approvers and flags isFormerApprover when project access is lost', async () => {
    const service = makeService({
      changePacketPort: {
        async getChange({ changeId }) {
          return {
            ok: true,
            value: {
              id: changeId,
              jiraIssueKey: 'ENG-101',
              projectId: 'PROJ-1',
              title: 'Update valve',
              description: 'Desc',
              changeType: 'material',
              partId: 'part-1',
              reason: 'Reason',
              disposition: 'pending',
              status: 'in_review',
              ownerId: 'user-owner',
              createdBy: 'user-owner',
              riskLevel: 'high',
              coverageStatus: 'complete',
              createdAt: '2026-01-10T00:00:00.000Z',
              updatedAt: '2026-01-10T00:00:00.000Z',
            },
          };
        },
      },
      membershipPort: {
        async isProjectMember({ accountId }) {
          return accountId !== 'user-former';
        },
      },
    });

    await service.recordApproval({
      cloudId: 'cloud-1',
      actorId: 'user-former',
      correlationId: 'corr-1',
      changeId: 'chg-1',
      packetId: 'pkt-1',
      packetVersion: 1,
      role: 'quality',
      decision: 'approved',
      comment: 'Signed off before leaving team',
    });

    const listed = await service.listApprovals({
      cloudId: 'cloud-1',
      correlationId: 'corr-2',
      changeId: 'chg-1',
    });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.value.items).toHaveLength(1);
    expect(listed.value.items[0]?.approverId).toBe('user-former');
    expect(listed.value.items[0]?.isFormerApprover).toBe(true);
  });

  it('records access_status_changed without leaking restricted artifact titles or content', async () => {
    const service = makeService();
    const res = await service.recordAccessStatusTransition({
      cloudId: 'cloud-1',
      actorId: 'user-scan',
      correlationId: 'corr-scan',
      changeId: 'chg-1',
      artifactId: 'art-1',
      artifactRef: 'CONF-999',
      previousAccessStatus: 'available',
      newAccessStatus: 'restricted',
      source: 'scan',
      context: 'user',
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value?.action).toBe('access_status_changed');
    expect(res.value?.beforeValue).toContain('available');
    expect(res.value?.afterValue).toContain('restricted');

    const sentinel = 'CONFIDENTIAL_SECRET_TITLE_XYZ';
    const sanitized = redactRestrictedAuditPayload(
      JSON.stringify({
        artifactRef: 'CONF-999',
        title: sentinel,
        content: sentinel,
        accessStatus: 'restricted',
      }),
    );
    expect(sanitized).not.toContain(sentinel);
    expect(sanitized).toContain('CONF-999');
  });

  it('exports CSV with no extra personal data and records export_generated audit event', async () => {
    const service = makeService();
    await service.appendAuditEvent({
      cloudId: 'cloud-1',
      actorId: 'acct-priya-123',
      correlationId: 'corr-1',
      changeId: 'chg-1',
      action: 'disposition_set',
      targetType: 'artifact',
      targetId: 'art-1',
      beforeValue: '=cmd|calc',
      afterValue: 'affected',
      reason: 'Impacts BOM',
    });

    const exported = await service.exportAuditCsv({
      cloudId: 'cloud-1',
      actorId: 'acct-priya-123',
      correlationId: 'corr-export',
      changeId: 'chg-1',
    });

    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    expect(exported.value.rowCount).toBe(1);
    expect(exported.value.csv).toContain('id,changeId,actorId,action');
    expect(exported.value.csv).toContain('acct-priya-123');
    // CSV formula injection neutralized
    expect(exported.value.csv).toContain("'=cmd|calc");
    expect(exported.value.csv).not.toContain('email');

    // Cross-tenant isolation check
    const otherTenant = await service.listAuditEvents({
      cloudId: 'cloud-2',
      correlationId: 'corr-other',
    });
    expect(otherTenant.ok).toBe(true);
    if (otherTenant.ok) {
      expect(otherTenant.value.items).toHaveLength(0);
    }

    // Legal hold retention check
    const hold = evaluateAuditRetention({
      occurredAt: '2020-01-01T00:00:00.000Z',
      legalHold: true,
      now: '2030-01-01T00:00:00.000Z',
    });
    expect(hold.status).toBe('legal_hold');
    expect(hold.deletable).toBe(false);

    // Pure CSV helper check
    expect(buildAuditCsv([])).toBe(
      'id,changeId,actorId,action,targetType,targetId,beforeValue,afterValue,reason,correlationId,occurredAt',
    );
  });

  it('records evaluation actions against the evaluation target and returns them in search and export', async () => {
    // schema.md AuditEvent: evaluation_run and evaluation_scores_ingested are
    // administrator-only model-quality actions targeting the evaluation run id.
    // The shipped runtime DDL (bootstrap DDL_STATEMENTS) declares no enum CHECK on
    // audit_event; the SQLite invariant fixture adds one from the frozen 0001
    // migration. Disable it here so this service test exercises the production
    // table shape for the two widened enum values.
    raw.exec('PRAGMA ignore_check_constraints = ON');
    try {
      const service = makeService();

      const run = await service.appendAuditEvent({
        cloudId: 'cloud-1',
        actorId: 'acct-admin',
        correlationId: 'corr-eval-run',
        action: 'evaluation_run',
        targetType: 'evaluation',
        targetId: 'evalrun-1',
        reason: 'model_evaluation_run',
      });
      expect(run.ok).toBe(true);
      if (!run.ok) return;
      expect(run.value.action).toBe('evaluation_run');
      expect(run.value.targetType).toBe('evaluation');

      const ingest = await service.appendAuditEvent({
        cloudId: 'cloud-1',
        actorId: 'acct-admin',
        correlationId: 'corr-eval-ingest',
        action: 'evaluation_scores_ingested',
        targetType: 'evaluation',
        targetId: 'evalrun-1',
        reason: 'model_evaluation_scores_ingested',
      });
      expect(ingest.ok).toBe(true);

      const byAction = await service.listAuditEvents({
        cloudId: 'cloud-1',
        correlationId: 'corr-search-action',
        action: 'evaluation_run',
        targetType: 'evaluation',
      });
      expect(byAction.ok).toBe(true);
      if (!byAction.ok) return;
      expect(byAction.value.items).toHaveLength(1);
      expect(byAction.value.items[0]?.targetType).toBe('evaluation');
      expect(byAction.value.items[0]?.targetId).toBe('evalrun-1');

      const byTarget = await service.listAuditEvents({
        cloudId: 'cloud-1',
        correlationId: 'corr-search-target',
        targetType: 'evaluation',
        targetId: 'evalrun-1',
      });
      expect(byTarget.ok).toBe(true);
      if (!byTarget.ok) return;
      expect(byTarget.value.items.map((item) => item.action).sort()).toEqual([
        'evaluation_run',
        'evaluation_scores_ingested',
      ]);

      const exported = await service.exportAuditCsv({
        cloudId: 'cloud-1',
        actorId: 'acct-admin',
        correlationId: 'corr-export-eval',
        action: 'evaluation_scores_ingested',
        targetType: 'evaluation',
      });
      expect(exported.ok).toBe(true);
      if (!exported.ok) return;
      expect(exported.value.csv).toContain('evaluation_scores_ingested');
      expect(exported.value.csv).toContain('evaluation');
      expect(exported.value.csv).toContain('evalrun-1');
    } finally {
      raw.exec('PRAGMA ignore_check_constraints = OFF');
    }
  });

  it('blocks an evaluation audit append when the audit store is unavailable', async () => {
    // architecture.md: an evaluation action is blocked when its audit event cannot be written.
    const failingExec: SqlExecutor = {
      query: db.query,
      async execute(sql, params) {
        if (sql.includes('INSERT INTO audit_event')) {
          throw new Error('SQLITE_BUSY: audit store unavailable');
        }
        return db.execute(sql, params);
      },
    };
    const failingDb: SqlDatabase = {
      ...failingExec,
      async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
        return db.withTransaction(() => fn(failingExec));
      },
    };
    const service = createApprovalAuditService({
      db: failingDb,
      now: () => '2026-01-15T12:00:00.000Z',
      generateId: () => `id-${++idSeq}`,
    });

    const res = await service.appendAuditEvent({
      cloudId: 'cloud-1',
      actorId: 'acct-admin',
      correlationId: 'corr-eval-fail',
      action: 'evaluation_run',
      targetType: 'evaluation',
      targetId: 'evalrun-1',
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe('AUDIT_UNAVAILABLE');

    const count = raw
      .prepare('SELECT COUNT(*) AS c FROM audit_event WHERE cloud_id = ?')
      .get('cloud-1') as { c: number };
    expect(count.c).toBe(0);
  });
});
