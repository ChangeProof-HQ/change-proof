/**
 * Migration validator for ChangeProof (migrations/AGENTS.md, Issue #6).
 * Checks:
 *  1. Migration filenames match NNNN_<slug>.sql and are contiguous from 0001.
 *  2. All migrations execute cleanly in numeric order on in-memory SQLite.
 *  3. Parity against .contracts/schemas/*.json: every entity has a snake_case
 *     table, every property has a snake_case column with matching nullability,
 *     no extra undocumented columns exist beyond cloud_id, every index is
 *     led by cloud_id, and audit_event has update/delete prevention triggers.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = process.cwd();
const MIGRATIONS_DIR = path.join(ROOT, 'migrations');
const SCHEMAS_DIR = path.join(ROOT, '.contracts', 'schemas');

function toSnakeCase(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
}

const errors = [];

// 1. Validate migration file naming and contiguous numbering from 0001
const sqlFiles = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((name) => name.endsWith('.sql'))
  .sort();

if (sqlFiles.length === 0) {
  errors.push('No .sql migration files found in migrations/.');
}

const seenNumbers = new Set();
sqlFiles.forEach((file, idx) => {
  const match = /^(\d{4})_([a-z0-9_]+)\.sql$/.exec(file);
  if (!match) {
    errors.push(`Invalid migration filename "${file}": expected NNNN_<slug>.sql`);
    return;
  }
  const num = Number.parseInt(match[1], 10);
  if (seenNumbers.has(num)) {
    errors.push(`Duplicate migration number ${match[1]} in "${file}"`);
  }
  seenNumbers.add(num);
  const expected = idx + 1;
  if (num !== expected) {
    errors.push(
      `Non-contiguous migration number in "${file}": expected ${String(expected).padStart(4, '0')}`,
    );
  }
});

// 2. Apply migrations in numeric order to in-memory SQLite
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON;');

for (const file of sqlFiles) {
  const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
  try {
    db.exec(sql);
  } catch (err) {
    errors.push(`Failed to apply "${file}": ${err instanceof Error ? err.message : String(err)}`);
  }
}

// 3. Validate parity against .contracts/schemas/*.json
const schemaFiles = fs
  .readdirSync(SCHEMAS_DIR)
  .filter((name) => name.endsWith('.json'))
  .sort();

if (schemaFiles.length === 0) {
  errors.push('No .json schema files found in .contracts/schemas/.');
}

const existingTables = new Set(
  db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((row) => row.name),
);

const expectedTables = new Set();

// Documented non-entity tables. architecture.md (Product Events) declares the private
// product-event store while keeping schema.md at its 15 entities, so it has no
// `.contracts/schemas/*.json` entity contract.
const documentedNonEntityTables = new Set(['product_event']);

for (const schemaFile of schemaFiles) {
  const schema = JSON.parse(fs.readFileSync(path.join(SCHEMAS_DIR, schemaFile), 'utf8'));
  const tableName = toSnakeCase(schema.title);
  expectedTables.add(tableName);

  if (!existingTables.has(tableName)) {
    errors.push(`Missing table "${tableName}" for schema ${schema.title} (${schemaFile})`);
    continue;
  }

  const columns = db.prepare(`PRAGMA table_info("${tableName}")`).all();
  const columnMap = new Map(columns.map((col) => [col.name, col]));

  // Verify tenant scope column
  const cloudIdCol = columnMap.get('cloud_id');
  if (!cloudIdCol) {
    errors.push(`Table "${tableName}" is missing mandatory tenant scope column "cloud_id"`);
  } else if (cloudIdCol.notnull !== 1) {
    errors.push(`Table "${tableName}" column "cloud_id" must be NOT NULL`);
  }

  // Verify every schema property exists with matching nullability
  const requiredSet = new Set(schema.required ?? []);
  const expectedCols = new Set(['cloud_id']);

  for (const propName of Object.keys(schema.properties ?? {})) {
    const colName = toSnakeCase(propName);
    expectedCols.add(colName);
    const col = columnMap.get(colName);
    if (!col) {
      errors.push(
        `Table "${tableName}" is missing column "${colName}" (from ${schema.title}.${propName})`,
      );
      continue;
    }
    const shouldBeNotNull =
      !(
        Array.isArray(schema.properties[propName]?.type) &&
        schema.properties[propName].type.includes('null')
      ) && requiredSet.has(propName)
        ? 1
        : 0;
    if (col.notnull !== shouldBeNotNull) {
      errors.push(
        `Table "${tableName}" column "${colName}" notnull=${col.notnull}, expected ${shouldBeNotNull} (required=${requiredSet.has(propName)})`,
      );
    }
  }

  // Verify no undocumented extra columns exist
  for (const colName of columnMap.keys()) {
    if (!expectedCols.has(colName)) {
      errors.push(
        `Table "${tableName}" has undocumented column "${colName}" not present in ${schemaFile}`,
      );
    }
  }

  // Verify every index on the table is led by cloud_id
  const indexes = db.prepare(`PRAGMA index_list("${tableName}")`).all();
  for (const idx of indexes) {
    const idxCols = db.prepare(`PRAGMA index_info("${idx.name}")`).all();
    if (idxCols.length === 0 || idxCols[0].name !== 'cloud_id') {
      errors.push(`Index "${idx.name}" on "${tableName}" must be led by "cloud_id"`);
    }
  }

  // Verify CHECK enum membership matches the published schema enum.
  const tableSql = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName)?.sql;
  if (typeof tableSql === 'string') {
    for (const [propName, property] of Object.entries(schema.properties ?? {})) {
      if (!Array.isArray(property?.enum)) {
        continue;
      }
      const colName = toSnakeCase(propName);
      const check = new RegExp(`CHECK\\s*\\(\\s*${colName}\\s+IN\\s*\\(([^)]*)\\)`, 'i').exec(
        tableSql,
      );
      if (!check) {
        errors.push(
          `Table "${tableName}" column "${colName}" has no CHECK enum constraint (from ${schemaFile})`,
        );
        continue;
      }
      const actual = [...check[1].matchAll(/'([^']*)'/g)].map((match) => match[1]);
      const expected = property.enum;
      const missing = expected.filter((value) => !actual.includes(value));
      const extra = actual.filter((value) => !expected.includes(value));
      if (missing.length > 0 || extra.length > 0) {
        errors.push(
          `Table "${tableName}" column "${colName}" enum mismatch (from ${schemaFile}): missing [${missing.join(', ')}], extra [${extra.join(', ')}]`,
        );
      }
    }
  }
}

for (const tableName of existingTables) {
  if (!expectedTables.has(tableName) && !documentedNonEntityTables.has(tableName)) {
    errors.push(
      `Undocumented table "${tableName}" has no corresponding schema in .contracts/schemas/`,
    );
  }
}

// 4. Verify audit_event append-only triggers exist
const triggers = db
  .prepare(
    "SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'audit_event'",
  )
  .all();
const hasUpdateTrigger = triggers.some((t) => /BEFORE\s+UPDATE/i.test(t.sql));
const hasDeleteTrigger = triggers.some((t) => /BEFORE\s+DELETE/i.test(t.sql));
if (!hasUpdateTrigger) {
  errors.push('Table "audit_event" is missing BEFORE UPDATE append-only trigger');
}
if (!hasDeleteTrigger) {
  errors.push('Table "audit_event" is missing BEFORE DELETE append-only trigger');
}

db.close();

if (errors.length > 0) {
  for (const error of errors) {
    console.error(`ERROR: ${error}`);
  }
  process.exit(1);
}

console.log(
  `validate:migrations passed (${sqlFiles.length} migration(s), ${schemaFiles.length} schema(s) verified).`,
);
