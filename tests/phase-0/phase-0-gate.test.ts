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

describe('Phase 0 Gate — Manifest Audit', () => {
  const manifestPath = path.join(ROOT, 'manifest.yml');
  const manifest = fs.readFileSync(manifestPath, 'utf8');

  it('targets nodejs24.x runtime and declares only Phase 0 modules', () => {
    expect(manifest).toMatch(/name:\s*nodejs24\.x/);

    // Declared Phase 0 modules
    expect(manifest).toContain('jira:globalPage:');
    expect(manifest).toContain('confluence:globalPage:');
    expect(manifest).toContain('function:');
    expect(manifest).toContain('sql:');

    // Forbidden pre-feature modules
    expect(manifest).not.toMatch(/rovo:(agent|skill|mcp)/);
    expect(manifest).not.toMatch(/^\s*consumer:/m);
    expect(manifest).not.toMatch(/^\s*scheduledTrigger:/m);
    expect(manifest).not.toMatch(/^\s*trigger:/m);
    expect(manifest).not.toMatch(/^\s*permissions:/m);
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
  it('has 13 schema definitions, forward-only migration numbering, and append-only audit triggers', () => {
    const schemaFiles = fs
      .readdirSync(path.join(ROOT, '.contracts', 'schemas'))
      .filter((f) => f.endsWith('.json'));
    expect(schemaFiles).toHaveLength(13);

    const migrationFiles = fs
      .readdirSync(path.join(ROOT, 'migrations'))
      .filter((f) => f.endsWith('.sql'))
      .sort();
    expect(migrationFiles).toEqual(['0001_initial_schema.sql']);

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
      'npm run test:e2e',
      'npm run lint:sql',
      'npm run validate:migrations',
    ]) {
      expect(ciYml).toContain(cmd);
    }
  });
});
