// @vitest-environment node
/**
 * audit_event evaluation-action migration suite (FEAT-005, NFR-025, NFR-026, NFR-027).
 *
 * 0008_audit_event_evaluation_actions.sql rebuilds audit_event to widen its CHECK
 * constraints. These tests execute the chain through 0007, seed audit rows, apply 0008,
 * and assert that every row, column, primary key, foreign key, index, and append-only
 * trigger survives while the two evaluation actions and the evaluation target type are
 * accepted.
 *
 * Spec: docs/ChangeProof/schema.md (AuditEvent); docs/ChangeProof/architecture.md
 *       (audit trail covers evaluation actions, append-only records);
 *       docs/ChangeProof/screens/05-audit-trail.md (audit filters).
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const MIGRATIONS_DIR = path.join(process.cwd(), 'migrations');
const REBUILD_MIGRATION = '0008_audit_event_evaluation_actions.sql';

const EXPECTED_COLUMNS = [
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
];

const EXPECTED_INDEXES = new Map<string, string[]>([
  ['idx_audit_event_cloud_occurred', ['cloud_id', 'occurred_at']],
  ['idx_audit_event_cloud_actor', ['cloud_id', 'actor_id', 'occurred_at']],
  ['idx_audit_event_cloud_target', ['cloud_id', 'target_type', 'target_id', 'occurred_at']],
  ['idx_audit_event_cloud_change', ['cloud_id', 'change_id', 'occurred_at']],
  ['idx_audit_event_cloud_action_occurred', ['cloud_id', 'action', 'occurred_at']],
]);

function migrationFiles(): string[] {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/.test(name))
    .sort();
}

function applyThrough(db: DatabaseSync, lastNumber: number): void {
  for (const file of migrationFiles()) {
    if (Number.parseInt(file.slice(0, 4), 10) > lastNumber) {
      break;
    }
    db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
}

function applyRebuildMigration(db: DatabaseSync): void {
  db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, REBUILD_MIGRATION), 'utf8'));
}

function countAuditRows(db: DatabaseSync): number {
  const row = db.prepare('SELECT COUNT(*) AS count FROM audit_event').get() as { count: number };
  return row.count;
}

function seedChange(db: DatabaseSync): void {
  const now = '2026-12-05T09:00:00.000Z';
  db.prepare(
    `INSERT INTO change_record (cloud_id, id, jira_issue_key, project_id, title, description, change_type, reason, disposition, status, owner_id, created_by, risk_level, coverage_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'cloud-1',
    'chg-1',
    'ECO-104',
    '10001',
    'Seal material change',
    'Replace the seal material',
    'material',
    'Supplier notice',
    'pending',
    'assessing',
    'owner-1',
    'owner-1',
    'medium',
    'incomplete',
    now,
    now,
  );
}

function insertAuditEvent(
  db: DatabaseSync,
  values: {
    id: string;
    action: string;
    targetType: string;
    targetId?: string;
    changeId?: string | null;
  },
): void {
  db.prepare(
    `INSERT INTO audit_event (cloud_id, id, change_id, actor_id, action, target_type, target_id, before_value, after_value, reason, correlation_id, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'cloud-1',
    values.id,
    values.changeId === undefined ? 'chg-1' : values.changeId,
    'acc-darius',
    values.action,
    values.targetType,
    values.targetId ?? 'target-1',
    'before',
    'after',
    'reason',
    'corr-1',
    '2026-12-05T09:05:00.000Z',
  );
}

function indexColumns(db: DatabaseSync, table: string): Map<string, string[]> {
  const indexes = db.prepare(`PRAGMA index_list("${table}")`).all() as Array<{
    name: string;
    origin: string;
  }>;
  const named = new Map<string, string[]>();
  for (const index of indexes) {
    if (index.origin === 'pk') {
      continue;
    }
    const columns = (
      db.prepare(`PRAGMA index_info("${index.name}")`).all() as Array<{ name: string }>
    ).map((column) => column.name);
    named.set(index.name, columns);
  }
  return named;
}

describe('0008_audit_event_evaluation_actions.sql (FEAT-005, NFR-025, NFR-026, NFR-027)', () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON;');
    applyThrough(db, 7);
    seedChange(db);
    insertAuditEvent(db, { id: 'evt-existing', action: 'change_created', targetType: 'change' });
  });

  afterEach(() => {
    db.close();
  });

  it('rebuilds audit_event without losing a row, column, key, index, or trigger', () => {
    const before = countAuditRows(db);
    const beforeRow = db.prepare('SELECT * FROM audit_event WHERE id = ?').get('evt-existing');
    const beforeColumns = (
      db.prepare('PRAGMA table_info("audit_event")').all() as Array<{ name: string }>
    ).map((column) => column.name);

    applyRebuildMigration(db);

    expect(countAuditRows(db)).toBe(before);

    const afterRow = db.prepare('SELECT * FROM audit_event WHERE id = ?').get('evt-existing');
    expect(afterRow).toEqual(beforeRow);

    const afterColumns = (
      db.prepare('PRAGMA table_info("audit_event")').all() as Array<{ name: string }>
    ).map((column) => column.name);
    expect(afterColumns).toEqual(beforeColumns);
    expect(afterColumns).toEqual(EXPECTED_COLUMNS);

    const primaryKey = (
      db.prepare('PRAGMA table_info("audit_event")').all() as Array<{ name: string; pk: number }>
    )
      .filter((column) => column.pk > 0)
      .sort((a, b) => a.pk - b.pk)
      .map((column) => column.name);
    expect(primaryKey).toEqual(['cloud_id', 'id']);

    const foreignKeys = db.prepare('PRAGMA foreign_key_list("audit_event")').all() as Array<{
      table: string;
      from: string;
      to: string;
    }>;
    expect(
      foreignKeys
        .filter((foreignKey) => foreignKey.table === 'change_record')
        .map((foreignKey) => `${foreignKey.from}->${foreignKey.to}`)
        .sort(),
    ).toEqual(['change_id->id', 'cloud_id->cloud_id']);

    expect(indexColumns(db, 'audit_event')).toEqual(EXPECTED_INDEXES);

    const triggers = (
      db
        .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ?")
        .all('audit_event') as Array<{ name: string; sql: string | null }>
    ).map((trigger) => trigger.name);
    expect(triggers.sort()).toEqual([
      'trg_audit_event_prevent_delete',
      'trg_audit_event_prevent_update',
    ]);

    expect(() =>
      db.prepare("UPDATE audit_event SET reason = 'tamper' WHERE id = ?").run('evt-existing'),
    ).toThrow(/append-only/);
    expect(() => db.prepare('DELETE FROM audit_event WHERE id = ?').run('evt-existing')).toThrow(
      /append-only/,
    );
  });

  it('accepts both evaluation actions with the evaluation target type', () => {
    applyRebuildMigration(db);

    expect(() =>
      insertAuditEvent(db, {
        id: 'evt-evaluation-run',
        action: 'evaluation_run',
        targetType: 'evaluation',
        targetId: 'eval-run-1',
      }),
    ).not.toThrow();

    expect(() =>
      insertAuditEvent(db, {
        id: 'evt-evaluation-scores',
        action: 'evaluation_scores_ingested',
        targetType: 'evaluation',
        targetId: 'eval-run-1',
      }),
    ).not.toThrow();

    const actions = (
      db
        .prepare('SELECT action FROM audit_event WHERE id LIKE ? ORDER BY id')
        .all('evt-evaluation-%') as Array<{ action: string }>
    ).map((row) => row.action);
    expect(actions).toEqual(['evaluation_run', 'evaluation_scores_ingested']);
  });

  it('rejects an unknown action and an unknown target type', () => {
    applyRebuildMigration(db);

    expect(() =>
      insertAuditEvent(db, {
        id: 'evt-unknown-action',
        action: 'model_promoted',
        targetType: 'change',
      }),
    ).toThrow(/CHECK constraint failed/);

    expect(() =>
      insertAuditEvent(db, {
        id: 'evt-unknown-target',
        action: 'evaluation_run',
        targetType: 'dataset',
      }),
    ).toThrow(/CHECK constraint failed/);

    expect(countAuditRows(db)).toBe(1);
  });
});
