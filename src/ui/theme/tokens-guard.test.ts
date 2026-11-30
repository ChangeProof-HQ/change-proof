/// <reference types="node" />
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const UI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED_FILES = new Set([
  path.join(UI_ROOT, 'theme', 'tokens.css'),
  path.join(UI_ROOT, 'theme', 'theme.ts'),
  path.join(UI_ROOT, 'theme', 'tokens.manifest.json'),
  path.join(UI_ROOT, 'theme', 'tokens-guard.test.ts'),
  path.join(UI_ROOT, 'theme', 'contrast.test.ts'),
]);

const FORBIDDEN_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: 'hex color', regex: /#[0-9a-fA-F]{3,8}\b/g },
  { name: 'rgb/rgba color', regex: /\brgba?\s*\(/gi },
  { name: 'hsl/hsla color', regex: /\bhsla?\s*\(/gi },
  { name: 'px/rem literal', regex: /\b\d+(?:\.\d+)?(?:px|rem)\b/g },
];

function collectUiFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectUiFiles(fullPath));
    } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('Design token discipline guard (NFR-031)', () => {
  it('forbids raw hex, rgb(), hsl(), and px/rem literals outside generated theme files', () => {
    const files = collectUiFiles(UI_ROOT).filter((f) => !ALLOWED_FILES.has(f));
    const violations: string[] = [];

    for (const filePath of files) {
      const content = fs.readFileSync(filePath, 'utf8');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, index) => {
        for (const { name, regex } of FORBIDDEN_PATTERNS) {
          regex.lastIndex = 0;
          const matches = line.match(regex);
          if (matches) {
            const rel = path.relative(UI_ROOT, filePath);
            violations.push(`${rel}:${index + 1} (${name}): ${matches.join(', ')}`);
          }
        }
      });
    }

    expect(violations).toEqual([]);
  });
});
