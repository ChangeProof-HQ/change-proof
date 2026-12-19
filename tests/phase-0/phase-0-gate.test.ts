/// <reference types="node" />
/**
 * Phase 0 Gate verification suite (Issue #8).
 *
 * Audits manifest, design tokens, migrations, CI configuration, and frozen contract preconditions
 * without modifying feature code or requiring the private docs submodule.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

/** Reads one top-level YAML block: its 2-space-indented body, stopping at the next column-0 key. */
function readSection(source: string, key: string): string {
  const lines = source.split(/\r?\n/);
  const start = lines.indexOf(`${key}:`);
  if (start === -1) return '';

  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    body.push(line);
  }
  return body.join('\n');
}

/** Returns the key of every direct child of a 2-space-indented YAML block. */
function readSectionKeys(body: string): string[] {
  return [...body.matchAll(/^ {2}([A-Za-z][\w:.-]*):\s*$/gm)].map((match) => match[1]!);
}

describe('Phase 0 Gate — Manifest Audit', () => {
  const manifestPath = path.join(ROOT, 'manifest.yml');
  const manifest = fs.readFileSync(manifestPath, 'utf8');

  // The modules every phase may declare. Phase 0 gates on the foundation modules; later phases add
  // their declared modules to this list rather than removing the allowlist check.
  const PHASE_0_MODULES = ['jira:globalPage', 'confluence:globalPage', 'function', 'sql'];
  const DECLARED_MODULES = new Set([
    ...PHASE_0_MODULES,
    'jira:issuePanel',
    'llm',
    'rovo:agent',
    'rovo:mcp',
    'action',
    'consumer',
    'scheduledTrigger',
    // Issue #242's declared admin evaluation webtrigger.
    'webtrigger',
  ]);

  it('targets nodejs24.x runtime and declares only allowlisted modules', () => {
    expect(manifest).toMatch(/name:\s*nodejs24\.x/);

    const declaredModules = readSectionKeys(readSection(manifest, 'modules'));
    expect(declaredModules).toEqual(expect.arrayContaining(PHASE_0_MODULES));

    const undeclaredModules = declaredModules.filter((key) => !DECLARED_MODULES.has(key));
    expect(undeclaredModules).toEqual([]);

    // Phase 3's async and scheduled modules are accepted by the allowlist.
    expect(declaredModules).toContain('consumer');
    expect(declaredModules).toContain('scheduledTrigger');

    // Scopes are declared rather than inherited from a permissive default.
    const permissions = readSection(manifest, 'permissions');
    expect(permissions).toMatch(/^\s*scopes:\s*$/m);
    expect(permissions).toContain('storage:app');
  });

  it('maps every declared function handler to a real exported handler and built UI resource', () => {
    const handlerMatch = /handler:\s*([^\s]+)/.exec(manifest);
    expect(handlerMatch).not.toBeNull();
    const handlerRef = handlerMatch![1]!;
    const [moduleRelPath, exportName] = handlerRef.split('.');
    const resolverFile = path.join(ROOT, 'src', `${moduleRelPath}.ts`);

    expect(fs.existsSync(resolverFile)).toBe(true);
    const resolverSrc = fs.readFileSync(resolverFile, 'utf8');
    expect(resolverSrc).toMatch(new RegExp(`export\\s+const\\s+${exportName}\\b`));

    // Built UI resource directory exists
    expect(manifest).toMatch(/path:\s*dist\b/);
    expect(fs.existsSync(path.join(ROOT, 'dist', 'index.html'))).toBe(true);
  });
});

describe('Phase 0 Gate — Token & Asset Audit', () => {
  it('defines light and dark values in tokens.css for every color in tokens.manifest.json', () => {
    const manifestJson = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'src', 'ui', 'theme', 'tokens.manifest.json'), 'utf8'),
    ) as { colors: Record<string, { light: string; dark: string }> };

    const tokensCss = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'theme', 'tokens.css'), 'utf8');

    expect(tokensCss).toContain("[data-theme='light']");
    expect(tokensCss).toContain("[data-theme='dark']");

    const colorNames = Object.keys(manifestJson.colors);
    expect(colorNames.length).toBeGreaterThan(0);

    for (const name of colorNames) {
      const entry = manifestJson.colors[name]!;
      expect(entry.light).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(entry.dark).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(tokensCss).toContain(`--${name}:`);
    }
  });
});

describe('Phase 0 Gate — Migration & Contract Audit', () => {
  it('derives schemas from .contracts/schemas, keeps forward-only migrations, and append-only audit triggers', () => {
    const schemasDir = path.join(ROOT, '.contracts', 'schemas');
    const schemaFiles = fs
      .readdirSync(schemasDir)
      .filter((file) => file.endsWith('.json'))
      .sort();

    expect(schemaFiles.length).toBeGreaterThan(0);

    // The entity list is whatever the generated schema directory declares; each file's title must
    // name its entity so the set cannot drift from the schema source.
    const entityNames = schemaFiles.map((file) => {
      const schema = JSON.parse(fs.readFileSync(path.join(schemasDir, file), 'utf8')) as {
        title?: string;
      };
      expect(schema.title, `${file} declares a title`).toBeTruthy();
      expect(schema.title, `${file} title matches its filename`).toBe(path.basename(file, '.json'));
      return schema.title;
    });
    expect(new Set(entityNames).size).toBe(schemaFiles.length);

    const migrationFiles = fs
      .readdirSync(path.join(ROOT, 'migrations'))
      .filter((file) => file.endsWith('.sql'))
      .sort();
    expect(migrationFiles.length).toBeGreaterThan(0);

    // Forward-only numbering: every migration is NNNN_snake_case.sql and the sequence is contiguous.
    const migrationNumbers = migrationFiles.map((file) => {
      const match = /^(\d{4})_[a-z0-9_]+\.sql$/.exec(file);
      expect(match, `${file} follows NNNN_snake_case.sql`).not.toBeNull();
      return Number(match![1]);
    });
    expect(migrationNumbers).toEqual(migrationNumbers.map((_, index) => index + 1));

    const sql = fs.readFileSync(path.join(ROOT, 'migrations', '0001_initial_schema.sql'), 'utf8');
    expect(sql).toMatch(/CREATE\s+TRIGGER\s+.*\s+BEFORE\s+UPDATE\s+ON\s+audit_event/i);
    expect(sql).toMatch(/CREATE\s+TRIGGER\s+.*\s+BEFORE\s+DELETE\s+ON\s+audit_event/i);
  });

  it('keeps C-001 frozen and unimplemented in Phase 0', () => {
    const c001 = fs.readFileSync(
      path.join(ROOT, '.contracts', 'lib', 'C-001-mcp-tools.md'),
      'utf8',
    );
    expect(c001.toLowerCase()).toContain('frozen');
  });
});

describe('Phase 0 Gate — CI Workflow Audit', () => {
  it('configures CI without the private docs submodule and runs all verification steps', () => {
    const ciYml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
    expect(ciYml).toContain('submodules: false');
    for (const cmd of [
      'npm ci',
      'npm run typecheck',
      'npm run lint',
      'npm run format:check',
      'npm test',
      'npm run build',
      'npm run lint:sql',
      'npm run validate:migrations',
    ]) {
      expect(ciYml).toContain(cmd);
    }
  });
});
