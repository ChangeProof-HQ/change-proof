import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SqlDatabase, SqlExecutor, SqlParameter } from '../../../src/services/config';

const MIGRATION_FILES = [
  '0001_initial_schema.sql',
  '0002_approval_immutability_and_indexes.sql',
];

export function createPhase2TestDb(): { db: SqlDatabase; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  for (const file of MIGRATION_FILES) {
    const migrationPath = path.join(process.cwd(), 'migrations', file);
    raw.exec(fs.readFileSync(migrationPath, 'utf8'));
  }

  const toSqliteParams = (params: readonly SqlParameter[]) =>
    params.map((p) => (typeof p === 'boolean' ? (p ? 1 : 0) : p));

  const executor: SqlExecutor = {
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
