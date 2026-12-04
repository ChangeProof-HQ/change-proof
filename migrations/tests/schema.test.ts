// @vitest-environment node
/**
 * Schema invariant test suite for ChangeProof Forge SQL migrations.
 *
 * Spec: docs/ChangeProof/schema.md (all 13 entities);
 *       docs/ChangeProof/architecture.md (Persistence Layer, Data Stores);
 *       docs/ChangeProof/nfr.md (NFR-021, NFR-033).
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const MIGRATIONS_DIR = path.join(ROOT, 'migrations');
const SCHEMAS_DIR = path.join(ROOT, '.contracts', 'schemas');

function toSnakeCase(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
}

interface SchemaDefinition {
  title: string;
  properties: Record<string, { type: string | string[]; enum?: string[]; format?: string }>;
  required?: string[];
}

function loadSchemas(): SchemaDefinition[] {
  return fs
    .readdirSync(SCHEMAS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(SCHEMAS_DIR, f), 'utf8')) as SchemaDefinition);
}

function applyAllMigrations(db: DatabaseSync): void {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    db.exec(sql);
  }
}

describe('0001_initial_schema.sql (NFR-021, NFR-033)', () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON;');
    applyAllMigrations(db);
  });

  afterEach(() => {
    db.close();
  });

  it('creates a table for every entity in .contracts/schemas with cloud_id tenant scope', () => {
    const schemas = loadSchemas();
    expect(schemas).toHaveLength(15);

    const tables = new Set(
      (
        db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
          )
          .all() as Array<{ name: string }>
      ).map((r) => r.name),
    );

    for (const schema of schemas) {
      const tableName = toSnakeCase(schema.title);
      expect(tables.has(tableName), `Missing table ${tableName}`).toBe(true);

      const cols = db.prepare(`PRAGMA table_info("${tableName}")`).all() as Array<{
        name: string;
        notnull: number;
      }>;
      const colMap = new Map(cols.map((c) => [c.name, c]));

      const cloudId = colMap.get('cloud_id');
      expect(cloudId, `Missing cloud_id on ${tableName}`).toBeDefined();
      expect(cloudId?.notnull).toBe(1);

      const requiredSet = new Set(schema.required ?? []);
      for (const propName of Object.keys(schema.properties)) {
        const colName = toSnakeCase(propName);
        const col = colMap.get(colName);
        expect(col, `Missing column ${tableName}.${colName}`).toBeDefined();
        const property = schema.properties[propName];
        const nullable = Array.isArray(property?.type) && property.type.includes('null');
        expect(col?.notnull, `Nullability mismatch on ${tableName}.${colName}`).toBe(
          !nullable && requiredSet.has(propName) ? 1 : 0,
        );
      }

      const indexes = db.prepare(`PRAGMA index_list("${tableName}")`).all() as Array<{
        name: string;
      }>;
      for (const idx of indexes) {
        const idxCols = db.prepare(`PRAGMA index_info("${idx.name}")`).all() as Array<{
          name: string;
        }>;
        expect(idxCols[0]?.name, `Index ${idx.name} on ${tableName} must lead with cloud_id`).toBe(
          'cloud_id',
        );
      }
    }
  });

  it('enforces enum CHECK constraints, NOT NULL constraints, and tenant-scoped uniqueness', () => {
    const now = '2026-11-30T00:00:00.000Z';

    // Seed valid part_record
    db.prepare(
      `INSERT INTO part_record (cloud_id, id, part_number, name, lifecycle_status, owner_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('cloud-1', 'part-1', 'PN-100', 'Valve Assembly', 'active', 'user-1', now, now);

    // Invalid enum value for lifecycle_status must fail
    expect(() =>
      db
        .prepare(
          `INSERT INTO part_record (cloud_id, id, part_number, name, lifecycle_status, owner_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('cloud-1', 'part-2', 'PN-200', 'Pump', 'retired', 'user-1', now, now),
    ).toThrow();

    // Same part_number in a different cloud_id is allowed (tenant-scoped uniqueness)
    expect(() =>
      db
        .prepare(
          `INSERT INTO part_record (cloud_id, id, part_number, name, lifecycle_status, owner_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('cloud-2', 'part-1', 'PN-100', 'Valve Assembly', 'active', 'user-2', now, now),
    ).not.toThrow();

    // Duplicate part_number in the same cloud_id must fail
    expect(() =>
      db
        .prepare(
          `INSERT INTO part_record (cloud_id, id, part_number, name, lifecycle_status, owner_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('cloud-1', 'part-3', 'PN-100', 'Duplicate', 'active', 'user-1', now, now),
    ).toThrow();
  });

  it('enforces append-only triggers on audit_event rejecting UPDATE and DELETE (NFR-021)', () => {
    const now = '2026-11-30T00:00:00.000Z';

    db.prepare(
      `INSERT INTO audit_event (cloud_id, id, actor_id, action, target_type, target_id, correlation_id, occurred_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('cloud-1', 'evt-1', 'user-1', 'change_created', 'change', 'chg-1', 'corr-1', now);

    expect(() =>
      db
        .prepare(`UPDATE audit_event SET reason = 'tamper' WHERE cloud_id = ? AND id = ?`)
        .run('cloud-1', 'evt-1'),
    ).toThrow(/append-only/);

    expect(() =>
      db.prepare(`DELETE FROM audit_event WHERE cloud_id = ? AND id = ?`).run('cloud-1', 'evt-1'),
    ).toThrow(/append-only/);

    const row = db
      .prepare(`SELECT id, action FROM audit_event WHERE cloud_id = ? AND id = ?`)
      .get('cloud-1', 'evt-1') as { id: string; action: string } | undefined;
    expect(row).toEqual({ id: 'evt-1', action: 'change_created' });
  });

  it('validates JSON array constraints on impact_artifact and app_config', () => {
    const now = '2026-11-30T00:00:00.000Z';

    db.prepare(
      `INSERT INTO part_record (cloud_id, id, part_number, name, lifecycle_status, owner_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('cloud-1', 'part-1', 'PN-100', 'Valve', 'active', 'user-1', now, now);

    db.prepare(
      `INSERT INTO change_record (cloud_id, id, jira_issue_key, project_id, title, description, change_type, part_id, reason, disposition, status, owner_id, created_by, risk_level, coverage_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'cloud-1',
      'chg-1',
      'ENG-1',
      '10001',
      'Update valve seal',
      'Replace seal material',
      'material',
      'part-1',
      'Supplier discontinuation',
      'pending',
      'draft',
      'user-1',
      'user-1',
      'medium',
      'not_started',
      now,
      now,
    );

    // Valid JSON array in relationships succeeds
    expect(() =>
      db
        .prepare(
          `INSERT INTO impact_artifact (cloud_id, id, change_id, artifact_type, artifact_ref, relationships, access_status, access_status_checked_at, access_status_source, access_status_context, disposition, severity, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          'cloud-1',
          'art-1',
          'chg-1',
          'confluence_page',
          '12345',
          JSON.stringify(['documents', 'specifies']),
          'available',
          now,
          'scan',
          'user',
          'unknown',
          'medium',
          'graph_scan',
          now,
          now,
        ),
    ).not.toThrow();

    // Non-array JSON in relationships fails CHECK constraint
    expect(() =>
      db
        .prepare(
          `INSERT INTO impact_artifact (cloud_id, id, change_id, artifact_type, artifact_ref, relationships, access_status, access_status_checked_at, access_status_source, access_status_context, disposition, severity, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          'cloud-1',
          'art-2',
          'chg-1',
          'confluence_page',
          '12346',
          '{"not":"an-array"}',
          'available',
          now,
          'scan',
          'user',
          'unknown',
          'medium',
          'graph_scan',
          now,
          now,
        ),
    ).toThrow();
  });
});

describe('0003_notifications_and_disposition_due.sql (FEAT-012, NFR-011, NFR-024)', () => {
  let db: DatabaseSync;
  const now = '2026-12-04T09:00:00.000Z';

  beforeEach(() => {
    db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON;');
    applyAllMigrations(db);
  });

  afterEach(() => {
    db.close();
  });

  function seedChange(): void {
    db.prepare(
      `INSERT INTO change_record (cloud_id, id, jira_issue_key, project_id, title, description, change_type, reason, disposition, status, owner_id, created_by, risk_level, coverage_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'cloud-1',
      'chg-1',
      'ENG-1',
      '10001',
      'Seal material change',
      'Replace the seal',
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

  it('stores dispositionDueAt as a nullable UTC timestamp on impact_artifact', () => {
    seedChange();
    db.prepare(
      `INSERT INTO impact_artifact (cloud_id, id, change_id, artifact_type, artifact_ref, relationships, access_status, access_status_checked_at, access_status_source, access_status_context, disposition, severity, source, disposition_due_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'cloud-1',
      'art-1',
      'chg-1',
      'confluence_page',
      '12345',
      JSON.stringify(['documents']),
      'available',
      now,
      'scan',
      'user',
      'unknown',
      'medium',
      'graph_scan',
      '2026-12-06T17:00:00.000Z',
      now,
      now,
    );

    const row = db
      .prepare(`SELECT disposition_due_at FROM impact_artifact WHERE cloud_id = ? AND id = ?`)
      .get('cloud-1', 'art-1') as { disposition_due_at: string | null };
    expect(row.disposition_due_at).toBe('2026-12-06T17:00:00.000Z');

    db.prepare(
      `INSERT INTO impact_artifact (cloud_id, id, change_id, artifact_type, artifact_ref, relationships, access_status, access_status_checked_at, access_status_source, access_status_context, disposition, severity, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'cloud-1',
      'art-2',
      'chg-1',
      'jira_work_item',
      'ENG-2',
      JSON.stringify(['implements']),
      'available',
      now,
      'scan',
      'user',
      'unknown',
      'low',
      'link_scan',
      now,
      now,
    );

    const nullRow = db
      .prepare(`SELECT disposition_due_at FROM impact_artifact WHERE cloud_id = ? AND id = ?`)
      .get('cloud-1', 'art-2') as { disposition_due_at: string | null };
    expect(nullRow.disposition_due_at).toBeNull();
  });

  it('enforces one channel preference per user and the channel enum', () => {
    db.prepare(
      `INSERT INTO notification_preference (cloud_id, id, user_id, channel, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run('cloud-1', 'pref-1', 'user-1', 'both', now, now);

    expect(() =>
      db
        .prepare(
          `INSERT INTO notification_preference (cloud_id, id, user_id, channel, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run('cloud-1', 'pref-2', 'user-1', 'email', now, now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO notification_preference (cloud_id, id, user_id, channel, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run('cloud-1', 'pref-3', 'user-2', 'sms', now, now),
    ).toThrow();
  });

  it('enforces notification delivery enums, attempt counts, and tenant-scoped references', () => {
    seedChange();
    db.prepare(
      `INSERT INTO notification (cloud_id, id, recipient_id, notification_type, channel, change_id, deduplication_key, delivery_status, attempt_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'cloud-1',
      'ntf-1',
      'owner-1',
      'drift_detected',
      'in_app',
      'chg-1',
      'chg-1',
      'delivered',
      0,
      now,
      now,
    );

    expect(() =>
      db
        .prepare(
          `INSERT INTO notification (cloud_id, id, recipient_id, notification_type, channel, deduplication_key, delivery_status, attempt_count, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('cloud-1', 'ntf-2', 'owner-1', 'drift_detected', 'sms', 'k', 'queued', 0, now, now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO notification (cloud_id, id, recipient_id, notification_type, channel, deduplication_key, delivery_status, attempt_count, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('cloud-1', 'ntf-3', 'owner-1', 'drift_detected', 'email', 'k', 'queued', -1, now, now),
    ).toThrow();

    // A notification cannot reference a change in another installation.
    expect(() =>
      db
        .prepare(
          `INSERT INTO notification (cloud_id, id, recipient_id, notification_type, channel, change_id, deduplication_key, delivery_status, attempt_count, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          'cloud-2',
          'ntf-4',
          'owner-1',
          'drift_detected',
          'in_app',
          'chg-1',
          'chg-1',
          'delivered',
          0,
          now,
          now,
        ),
    ).toThrow();
  });
});
