import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SqlDatabase, SqlExecutor, SqlParameter } from '../../../src/services/config';

/**
 * Phase 3 gate database: applies every shipped migration in numeric order so the
 * registry, notification, and coverage suites exercise the real schema
 * (FEAT-009, FEAT-010, FEAT-011, FEAT-012, NFR-024).
 */
const MIGRATION_FILES = [
  '0001_initial_schema.sql',
  '0002_approval_immutability_and_indexes.sql',
  '0003_notifications_and_disposition_due.sql',
  '0004_registry_document_state.sql',
  '0005_coverage_gap_incorrect_certificate.sql',
];

export function createPhase3TestDb(): { db: SqlDatabase; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  for (const file of MIGRATION_FILES) {
    raw.exec(fs.readFileSync(path.join(process.cwd(), 'migrations', file), 'utf8'));
  }

  const toSqliteParams = (params: readonly SqlParameter[]) =>
    params.map((value) => (typeof value === 'boolean' ? (value ? 1 : 0) : value));

  const executor: SqlExecutor = {
    async query<Row = Record<string, unknown>>(sql: string, params: readonly SqlParameter[]) {
      return { rows: raw.prepare(sql).all(...toSqliteParams(params)) as Row[] };
    },
    async execute(sql: string, params: readonly SqlParameter[]) {
      const info = raw.prepare(sql).run(...toSqliteParams(params));
      return { changes: Number(info.changes) };
    },
  };

  const db: SqlDatabase = {
    ...executor,
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      raw.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(executor);
        raw.exec('COMMIT');
        return result;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
  };

  return { db, raw };
}
