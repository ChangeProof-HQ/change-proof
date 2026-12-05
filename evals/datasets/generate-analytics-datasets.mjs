#!/usr/bin/env node
/**
 * Emits the Forge-side evaluation dataset module from the canonical golden sets.
 *
 * Canonical source: evals/datasets/<capability>/{manifest.json,seed.json,cases/}
 * Derived output:   src/services/analytics/evaluation/datasets.generated.ts
 *
 * Run from the repository root after changing a dataset:
 *   node evals/datasets/generate-analytics-datasets.mjs
 *
 * Specs: NFR-025, NFR-026, NFR-027, evals/AGENTS.md, ADR-004.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, '..', '..');
const DATASETS_ROOT = join(REPO_ROOT, 'evals', 'datasets');
const OUTPUT_PATH = join(
  REPO_ROOT,
  'src',
  'services',
  'analytics',
  'evaluation',
  'datasets.generated.ts',
);

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function loadDataset(directory) {
  const datasetDir = join(DATASETS_ROOT, directory);
  const manifest = readJson(join(datasetDir, 'manifest.json'));
  const seed = readJson(join(datasetDir, 'seed.json'));

  const casesById = new Map();
  for (const ref of manifest.cases) {
    const fixture = readJson(join(datasetDir, ref.file));
    if (fixture.id !== ref.id) {
      throw new Error(
        `Case id mismatch in ${datasetDir}: manifest '${ref.id}' vs file '${fixture.id}'`,
      );
    }
    casesById.set(ref.id, {
      id: fixture.id,
      description: fixture.description,
      input: fixture.input,
      expected: fixture.expected,
    });
  }

  const cases = seed.caseOrder.map((id) => {
    const found = casesById.get(id);
    if (!found) {
      throw new Error(`Seed case '${id}' is missing from ${datasetDir} case index.`);
    }
    return found;
  });

  return {
    datasetId: manifest.datasetId,
    version: manifest.version,
    capability: manifest.capability,
    nfrId: manifest.nfrId,
    metricName: manifest.metricName,
    threshold: manifest.threshold,
    ...(manifest.refusalThreshold !== undefined
      ? { refusalThreshold: manifest.refusalThreshold }
      : {}),
    costCeilingUsd: manifest.costCeilingUsd,
    reviewerRoles: manifest.reviewerRoles,
    rubricRevision: manifest.rubricRevision,
    seed: seed.seed,
    caseOrder: seed.caseOrder,
    cases,
  };
}

const datasets = readdirSync(DATASETS_ROOT, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
  .map((entry) => loadDataset(entry.name))
  .sort((a, b) => a.datasetId.localeCompare(b.datasetId));

const header = `/**
 * GENERATED FILE - DO NOT EDIT.
 *
 * Source of truth: evals/datasets/ (manifest.json, seed.json, cases/).
 * Regenerate with: node evals/datasets/generate-analytics-datasets.mjs
 *
 * Specs: NFR-025, NFR-026, NFR-027, NFR-034, evals/AGENTS.md, ADR-004.
 */
import type { EvaluationDataset } from './dataset-contracts';

`;

const body = `export const EVALUATION_DATASETS: readonly EvaluationDataset[] = ${JSON.stringify(
  datasets,
  null,
  2,
)} as const;\n`;

writeFileSync(OUTPUT_PATH, `${header}${body}`, 'utf8');

// Keep generated output in the repository's Prettier form so a regeneration does
// not dirty the format check.
execFileSync(
  process.execPath,
  [join(REPO_ROOT, 'node_modules', 'prettier', 'bin', 'prettier.cjs'), '--write', OUTPUT_PATH],
  { stdio: 'ignore' },
);

console.log(`Wrote ${datasets.length} evaluation datasets to ${OUTPUT_PATH}`);
