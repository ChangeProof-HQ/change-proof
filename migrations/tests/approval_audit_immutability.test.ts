// @vitest-environment node
/**
 * Migration invariant tests for 0002_approval_immutability_and_indexes.sql.
 * Spec: FEAT-005, NFR-021, NFR-024.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

describe('0002_approval_immutability_and_indexes.sql (FEAT-005, NFR-021)', () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON;');
    const migrationsDir = path.join(process.cwd(), 'migrations');
    for (const file of fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort()) {
      db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
  });

  afterEach(() => {
    db.close();
  });

  it('prevents UPDATE and DELETE on approval_record via SQLite triggers', () => {
    const now = '2026-01-10T00:00:00.000Z';
    db.prepare(
      `INSERT INTO part_record (cloud_id, id, part_number, name, lifecycle_status, owner_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('cloud-1', 'part-1', 'PN-1', 'Part', 'active', 'user-1', now, now);

    db.prepare(
      `INSERT INTO change_record (cloud_id, id, jira_issue_key, project_id, title, description, change_type, part_id, reason, disposition, status, owner_id, created_by, risk_level, coverage_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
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

    db.prepare(
      `INSERT INTO approval_record (cloud_id, id, change_id, approver_id, role, decision, decided_at, packet_version, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('cloud-1', 'app-1', 'chg-1', 'user-1', 'quality', 'approved', now, 1, now);

    expect(() =>
      db.prepare(`UPDATE approval_record SET decision = 'rejected' WHERE id = 'app-1'`).run(),
    ).toThrow(/immutable/i);

    expect(() => db.prepare(`DELETE FROM approval_record WHERE id = 'app-1'`).run()).toThrow(
      /immutable/i,
    );
  });
});
