/**
 * SQL migration linter for ChangeProof (migrations/AGENTS.md).
 * Verifies SQLite syntax execution, required header metadata, and append-only
 * / non-destructive invariants (no UPDATE/DELETE/ON DELETE CASCADE on audit_event,
 * no DROP/TRUNCATE in forward-only migrations).
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'migrations');

const sqlFiles = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((name) => name.endsWith('.sql'))
  .sort();

if (sqlFiles.length === 0) {
  console.error('lint:sql failed: no .sql files found in migrations/');
  process.exit(1);
}

const errors = [];
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON;');

for (const file of sqlFiles) {
  const fullPath = path.join(MIGRATIONS_DIR, file);
  const content = fs.readFileSync(fullPath, 'utf8');

  // 1. Header metadata check
  for (const requiredHeader of ['-- Concern:', '-- Spec:', '-- Rollback:']) {
    if (!content.includes(requiredHeader)) {
      errors.push(`${file}: missing required header comment "${requiredHeader}"`);
    }
  }

  // 2. Strip comments for static policy checks
  const stripped = content.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

  // Disallow destructive statements or audit_event mutation. A documented table rebuild
  // (`-- Rebuild: <table>`) may replace that one table while preserving its rows and shape.
  // The append-only audit table is the one exception to "audit_event is never dropped":
  // a CHECK constraint cannot be widened in place, so its rebuild must also declare a
  // row-preservation assertion (`-- Row preservation: audit_event`) and prove it in the
  // migration test. Every other drop touching audit_event still fails.
  const rebuildTable = /^--\s*Rebuild:\s*([a-z0-9_]+)\s*$/im.exec(content)?.[1]?.toLowerCase();
  const preservedTable = /^--\s*Row preservation:\s*([a-z0-9_]+)\s*$/im
    .exec(content)?.[1]
    ?.toLowerCase();
  const dropStatements = [
    ...stripped.matchAll(/\bDROP\s+(TABLE|INDEX|TRIGGER)\s+(?:IF\s+EXISTS\s+)?([a-z0-9_]+)/gi),
  ];
  if (dropStatements.length > 0) {
    for (const match of dropStatements) {
      const kind = match[1]?.toLowerCase();
      const target = match[2]?.toLowerCase();
      const isDocumentedRebuild =
        kind === 'table' &&
        target !== undefined &&
        target === rebuildTable &&
        (target !== 'audit_event' || preservedTable === 'audit_event');
      if (!isDocumentedRebuild) {
        errors.push(
          `${file}: destructive DROP ${kind?.toUpperCase() ?? ''} statement is not allowed`,
        );
      }
    }
  } else if (/\bDROP\s+(TABLE|INDEX|TRIGGER)\b/i.test(stripped)) {
    errors.push(`${file}: destructive DROP statement is not allowed`);
  }
  if (/\bTRUNCATE\b/i.test(stripped)) {
    errors.push(`${file}: destructive TRUNCATE statement is not allowed`);
  }
  if (/\bON\s+DELETE\s+CASCADE\b/i.test(stripped)) {
    errors.push(`${file}: ON DELETE CASCADE is not allowed`);
  }
  if (/\bUPDATE\s+audit_event\b/i.test(stripped)) {
    errors.push(`${file}: UPDATE on audit_event is forbidden (NFR-021)`);
  }
  if (/\bDELETE\s+FROM\s+audit_event\b/i.test(stripped)) {
    errors.push(`${file}: DELETE on audit_event is forbidden (NFR-021)`);
  }

  // 3. Parse and execute against in-memory SQLite
  try {
    db.exec(content);
  } catch (err) {
    errors.push(
      `${file}: SQLite execution error: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

db.close();

if (errors.length > 0) {
  for (const error of errors) {
    console.error(`ERROR: ${error}`);
  }
  process.exit(1);
}

console.log(`lint:sql passed (${sqlFiles.length} migration file(s) checked).`);
