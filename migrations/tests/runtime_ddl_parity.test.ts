// @vitest-environment node
/**
 * Runtime DDL parity suite (NFR-021).
 *
 * The app applies `DDL_STATEMENTS` in `src/resolvers/bootstrap.ts` at runtime instead of applying
 * `migrations/`, so a migration-only change can silently miss production. This suite parses the
 * runtime DDL and compares its tables, columns, primary keys, indexes, and notification CHECK
 * constraints against the migration chain applied to an in-memory database. Drift fails the suite.
 *
 * Spec: docs/ChangeProof/schema.md (Notification, NotificationPreference,
 *       ImpactArtifact.dispositionDueAt, PartSupplierLink.approvedAt);
 *       docs/ChangeProof/architecture.md (Forge SQL persistence, forward-only migrations);
 *       docs/ChangeProof/nfr.md (NFR-021).
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const MIGRATIONS_DIR = path.join(ROOT, 'migrations');
const BOOTSTRAP_PATH = path.join(ROOT, 'src', 'resolvers', 'bootstrap.ts');

interface TableShape {
  /** Column name to whether the column is NOT NULL. */
  columns: Map<string, boolean>;
  primaryKey: string[];
  /** `${'unique'|'index'}:${column,column}` signatures; names are not compared. */
  indexes: Set<string>;
  /** Normalized CHECK expressions declared on the table. */
  checks: Set<string>;
}

function normalizeColumns(columns: string): string {
  return columns
    .split(',')
    .map((column) => column.trim().toLowerCase())
    .filter(Boolean)
    .join(',');
}

function normalizeCheck(expression: string): string {
  return expression
    .replace(/\s+/g, ' ')
    .replace(/\s*([,()])\s*/g, '$1')
    .trim()
    .toLowerCase();
}

function extractChecks(tableSql: string): Set<string> {
  const checks = new Set<string>();
  const checkStart = /CHECK\s*\(/gi;
  while (checkStart.exec(tableSql) !== null) {
    let depth = 1;
    let cursor = checkStart.lastIndex;
    while (cursor < tableSql.length && depth > 0) {
      if (tableSql[cursor] === '(') depth += 1;
      else if (tableSql[cursor] === ')') depth -= 1;
      cursor += 1;
    }
    checks.add(normalizeCheck(tableSql.slice(checkStart.lastIndex, cursor - 1)));
  }
  return checks;
}

function readRuntimeDdl(): Map<string, TableShape> {
  const source = fs.readFileSync(BOOTSTRAP_PATH, 'utf8');
  const start = source.indexOf('const DDL_STATEMENTS = [');
  const end = source.indexOf('\n];', start);
  expect(start, 'DDL_STATEMENTS array is missing from bootstrap.ts').toBeGreaterThanOrEqual(0);
  expect(end, 'DDL_STATEMENTS array is not terminated').toBeGreaterThan(start);

  const block = source.slice(start, end);
  const statements = [...block.matchAll(/`([\s\S]*?)`/g)].map((match) => match[1] ?? '');
  const tables = new Map<string, TableShape>();

  for (const statement of statements) {
    const tableMatch = statement.match(/CREATE TABLE IF NOT EXISTS\s+(\w+)\s*\(([\s\S]*)\)\s*$/i);
    expect(
      tableMatch,
      `Unrecognized runtime DDL statement: ${statement.slice(0, 60)}`,
    ).not.toBeNull();
    if (!tableMatch) continue;

    const [, tableName, body] = tableMatch;
    const shape: TableShape = {
      columns: new Map(),
      primaryKey: [],
      indexes: new Set(),
      checks: extractChecks(body),
    };

    for (const rawLine of body.split('\n')) {
      const line = rawLine.trim().replace(/,$/, '');
      if (!line) continue;

      const uniqueKey = line.match(/^UNIQUE\s+KEY\s+\w+\s*\(([^)]*)\)/i);
      if (uniqueKey?.[1] !== undefined) {
        shape.indexes.add(`unique:${normalizeColumns(uniqueKey[1])}`);
        continue;
      }

      const key = line.match(/^KEY\s+\w+\s*\(([^)]*)\)/i);
      if (key?.[1] !== undefined) {
        shape.indexes.add(`index:${normalizeColumns(key[1])}`);
        continue;
      }

      const primaryKey = line.match(/^PRIMARY\s+KEY\s*\(([^)]*)\)/i);
      if (primaryKey?.[1] !== undefined) {
        shape.primaryKey = primaryKey[1]
          .split(',')
          .map((column) => column.trim().toLowerCase())
          .filter(Boolean);
        continue;
      }

      if (/^(FOREIGN|CONSTRAINT|CHECK|INDEX)\b/i.test(line)) continue;

      const columnName = line.match(/^(\w+)\b/)?.[1];
      if (!columnName) continue;
      shape.columns.set(columnName.toLowerCase(), /\bNOT\s+NULL\b/i.test(line));
    }

    tables.set(tableName.toLowerCase(), shape);
  }

  return tables;
}

function applyMigrations(db: DatabaseSync): void {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort();
  for (const file of files) {
    db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
}

function readMigrationDdl(db: DatabaseSync): Map<string, TableShape> {
  const tables = new Map<string, TableShape>();

  const tableRows = db
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
    )
    .all() as Array<{ name: string; sql: string }>;

  for (const { name, sql } of tableRows) {
    const columns = db.prepare(`PRAGMA table_info("${name}")`).all() as Array<{
      name: string;
      notnull: number;
      pk: number;
    }>;

    const indexes = new Set<string>();
    const indexRows = (
      db.prepare(`PRAGMA index_list("${name}")`).all() as Array<{
        name: string;
        unique: number;
        origin: string;
      }>
    ).filter((index) => index.origin !== 'pk');

    for (const index of indexRows) {
      const indexColumns = (
        db.prepare(`PRAGMA index_info("${index.name}")`).all() as Array<{ name: string }>
      ).map((column) => column.name);
      indexes.add(
        `${index.unique ? 'unique' : 'index'}:${normalizeColumns(indexColumns.join(','))}`,
      );
    }

    tables.set(name, {
      columns: new Map(columns.map((column) => [column.name, column.notnull === 1])),
      primaryKey: columns
        .filter((column) => column.pk > 0)
        .sort((a, b) => a.pk - b.pk)
        .map((column) => column.name),
      indexes,
      checks: extractChecks(sql ?? ''),
    });
  }

  return tables;
}

describe('runtime DDL parity with migrations/ (NFR-021)', () => {
  let db: DatabaseSync;
  let runtime: Map<string, TableShape>;
  let migrations: Map<string, TableShape>;

  beforeEach(() => {
    db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON;');
    applyMigrations(db);
    runtime = readRuntimeDdl();
    migrations = readMigrationDdl(db);
  });

  afterEach(() => {
    db.close();
  });

  it('declares exactly the tables the migration chain creates', () => {
    expect([...runtime.keys()].sort()).toEqual([...migrations.keys()].sort());
  });

  it('matches every migration column and its nullability', () => {
    for (const [table, migrationTable] of migrations) {
      const runtimeTable = runtime.get(table);
      expect(runtimeTable, `Runtime DDL is missing table ${table}`).toBeDefined();
      if (!runtimeTable) continue;

      expect([...runtimeTable.columns.keys()].sort(), `Column set drift on ${table}`).toEqual(
        [...migrationTable.columns.keys()].sort(),
      );

      for (const [column, notNull] of migrationTable.columns) {
        expect(runtimeTable.columns.get(column), `Nullability drift on ${table}.${column}`).toBe(
          notNull,
        );
      }
    }
  });

  it('matches every migration primary key and index', () => {
    for (const [table, migrationTable] of migrations) {
      const runtimeTable = runtime.get(table);
      expect(runtimeTable, `Runtime DDL is missing table ${table}`).toBeDefined();
      if (!runtimeTable) continue;

      expect(runtimeTable.primaryKey, `Primary key drift on ${table}`).toEqual(
        migrationTable.primaryKey,
      );
      expect([...runtimeTable.indexes].sort(), `Index drift on ${table}`).toEqual(
        [...migrationTable.indexes].sort(),
      );
    }
  });

  it('declares the notification CHECK constraints the migrations declare', () => {
    for (const table of ['notification', 'notification_preference']) {
      const runtimeTable = runtime.get(table);
      const migrationTable = migrations.get(table);
      expect(runtimeTable, `Runtime DDL is missing table ${table}`).toBeDefined();
      expect(migrationTable, `Migration chain is missing table ${table}`).toBeDefined();
      if (!runtimeTable || !migrationTable) continue;

      expect([...runtimeTable.checks].sort(), `CHECK drift on ${table}`).toEqual(
        [...migrationTable.checks].sort(),
      );
    }
  });
});
