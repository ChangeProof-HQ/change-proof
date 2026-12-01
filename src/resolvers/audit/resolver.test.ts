// @vitest-environment node
/**
 * Unit tests for `src/resolvers/audit/`.
 * Specs: FEAT-005, NFR-017, NFR-020, NFR-021, NFR-024.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createApprovalAuditService,
  type SqlDatabase,
  type SqlExecutor,
  type SqlParameter,
} from '../../services/approval-audit';
import { withErrorBoundary } from '../index';
import { createInMemoryIdempotencyStore } from '../lib/idempotency';
import { createAuditResolvers } from './resolver';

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

  const toSqliteParams = (params: readonly SqlParameter[]) =>
    params.map((p) => (typeof p === 'boolean' ? (p ? 1 : 0) : p));

  const exec: SqlExecutor = {
    async query<Row = Record<string, unknown>>(sql: string, params: readonly SqlParameter[]) {
      return { rows: raw.prepare(sql).all(...toSqliteParams(params)) as Row[] };
    },
    async execute(sql: string, params: readonly SqlParameter[]) {
      const info = raw.prepare(sql).run(...toSqliteParams(params));
      return { changes: Number(info.changes) };
    },
  };

  return {
    raw,
    db: {
      query: exec.query,
      execute: exec.execute,
      async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
        raw.exec('BEGIN IMMEDIATE');
        try {
          const res = await fn(exec);
          raw.exec('COMMIT');
          return res;
        } catch (err) {
          raw.exec('ROLLBACK');
          throw err;
        }
      },
    },
  };
}

describe('Audit & Approval Resolvers (FEAT-005)', () => {
  let raw: DatabaseSync;
  let db: SqlDatabase;
  let allowProject = true;
  let allowSiteAudit = false;
  let resolvers: ReturnType<typeof createAuditResolvers>;

  beforeEach(() => {
    allowProject = true;
    allowSiteAudit = false;
    const created = createSqliteTestDb();
    raw = created.raw;
    db = created.db;

    const now = '2026-01-10T00:00:00.000Z';
    raw
      .prepare(
        `INSERT INTO part_record (cloud_id, id, part_number, name, lifecycle_status, owner_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('cloud-1', 'part-1', 'PN-1', 'Part', 'active', 'user-1', now, now);
    raw
      .prepare(
        `INSERT INTO change_record (cloud_id, id, jira_issue_key, project_id, title, description, change_type, part_id, reason, disposition, status, owner_id, created_by, risk_level, coverage_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'cloud-1',
        'chg-1',
        'ENG-1',
        'PROJ-1',
        'Title',
        'Desc',
        'design',
        'part-1',
        'Reason',
        'pending',
        'in_review',
        'user-1',
        'user-1',
        'medium',
        'complete',
        now,
        now,
      );

    let seq = 0;
    const approvalAuditService = createApprovalAuditService({
      db,
      now: () => '2026-01-15T00:00:00.000Z',
      generateId: () => `id-${++seq}`,
    });

    resolvers = createAuditResolvers({
      approvalAuditService,
      changeImpactService: {
        async getChange({ changeId }) {
          return {
            ok: true,
            value: {
              id: changeId,
              jiraIssueKey: 'ENG-1',
              projectId: 'PROJ-1',
              title: 'Title',
              description: 'Desc',
              changeType: 'design',
              partId: 'part-1',
              reason: 'Reason',
              disposition: 'pending',
              status: 'in_review',
              ownerId: 'user-1',
              createdBy: 'user-1',
              riskLevel: 'medium',
              coverageStatus: 'complete',
              createdAt: now,
              updatedAt: now,
            },
          };
        },
      },
      auth: {
        async canAccessProject() {
          return allowProject;
        },
        async canAccessSiteAudit() {
          return allowSiteAudit;
        },
      },
      idempotencyStore: createInMemoryIdempotencyStore(),
    });
  });

  afterEach(() => {
    raw.close();
  });

  const baseCtx = {
    accountId: 'acct-darius',
    cloudId: 'cloud-1',
    correlationId: 'corr-1',
  };

  it('rejects client-supplied identity fields via strict Zod validation', async () => {
    const res = (await withErrorBoundary(
      'recordApproval',
      resolvers.recordApproval,
    )({
      payload: {
        changeId: 'chg-1',
        role: 'quality',
        decision: 'approved',
        idempotencyKey: 'key-1',
        accountId: 'spoofed-user',
      },
      context: baseCtx,
    })) as { ok: false; error: { code: string } };

    expect(res.ok).toBe(false);
    expect(res.error.code).toBe('VALIDATION_ERROR');
  });

  it('denies access when project authorization fails', async () => {
    allowProject = false;
    const res = (await withErrorBoundary(
      'listAuditEvents',
      resolvers.listAuditEvents,
    )({
      payload: { changeId: 'chg-1' },
      context: baseCtx,
    })) as { ok: false; error: { code: string } };

    expect(res.ok).toBe(false);
    expect(res.error.code).toBe('FORBIDDEN');
  });

  it('records approval idempotently, blocks edit/delete, and exports CSV', async () => {
    const first = await resolvers.recordApproval({
      payload: {
        changeId: 'chg-1',
        role: 'quality',
        decision: 'approved',
        comment: 'Approved',
        idempotencyKey: 'idem-1',
      },
      context: baseCtx,
    });

    expect(first.deduplicated).toBe(false);

    const replay = await resolvers.recordApproval({
      payload: {
        changeId: 'chg-1',
        role: 'quality',
        decision: 'approved',
        comment: 'Approved',
        idempotencyKey: 'idem-1',
      },
      context: baseCtx,
    });

    expect(replay.approval.id).toBe(first.approval.id);

    const editErr = (await withErrorBoundary(
      'attemptEditApproval',
      resolvers.attemptEditApproval,
    )({
      payload: { approvalId: first.approval.id },
      context: baseCtx,
    })) as { ok: false; error: { code: string } };
    expect(editErr.ok).toBe(false);
    expect(editErr.error.code).toBe('FORBIDDEN');

    const csvRes = await resolvers.exportAuditCsv({
      payload: { changeId: 'chg-1' },
      context: baseCtx,
    });
    expect(csvRes.rowCount).toBe(2);
    expect(csvRes.csv).toContain('approval_recorded');
    expect(csvRes.csv).toContain('permission_denied');
  });
});
