// @vitest-environment node
/**
 * Parity and verifier-separation checks for the generated evaluation datasets.
 * Specs: NFR-025, NFR-026, NFR-027, NFR-034, evals/AGENTS.md, ADR-004.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_EVALUATION_DATASETS } from './datasets';

interface GeneratedCase {
  id: string;
  description: string;
  input: Record<string, unknown>;
  expected: {
    requiredRefs: string[];
    expectRefusal?: boolean;
    requiredKeywords?: string[];
    forbiddenSubstrings: string[];
  };
}

function loadCanonicalDatasets(): unknown[] {
  const datasetsRoot = path.join(process.cwd(), 'evals', 'datasets');
  const directories = fs
    .readdirSync(datasetsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();

  const datasets = directories.map((directory) => {
    const datasetDir = path.join(datasetsRoot, directory);
    const manifest = JSON.parse(
      fs.readFileSync(path.join(datasetDir, 'manifest.json'), 'utf8'),
    ) as {
      datasetId: string;
      version: string;
      capability: string;
      nfrId: string;
      metricName: string;
      threshold: number;
      refusalThreshold?: number;
      costCeilingUsd: number;
      reviewerRoles: string[];
      rubricRevision: string;
      cases: Array<{ id: string; file: string }>;
    };
    const seed = JSON.parse(fs.readFileSync(path.join(datasetDir, 'seed.json'), 'utf8')) as {
      seed: number;
      caseOrder: string[];
    };

    const casesById = new Map<string, GeneratedCase>();
    for (const ref of manifest.cases) {
      const fixture = JSON.parse(
        fs.readFileSync(path.join(datasetDir, ref.file), 'utf8'),
      ) as GeneratedCase;
      expect(fixture.id).toBe(ref.id);
      casesById.set(fixture.id, {
        id: fixture.id,
        description: fixture.description,
        input: fixture.input,
        expected: fixture.expected,
      });
    }

    const cases = seed.caseOrder.map((id) => {
      const fixture = casesById.get(id);
      if (!fixture) throw new Error(`Seed case '${id}' is missing from ${directory}.`);
      return fixture;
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
  });

  return datasets.sort((a, b) =>
    String((a as { datasetId: string }).datasetId).localeCompare(
      String((b as { datasetId: string }).datasetId),
    ),
  );
}

function listSourceFiles(directory: string): string[] {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...listSourceFiles(fullPath));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('generated evaluation datasets', () => {
  it('match the canonical evals/datasets files exactly', () => {
    expect(ALL_EVALUATION_DATASETS).toEqual(loadCanonicalDatasets());
  });

  it('keeps the verifier boundary: no src module imports the eval harness or datasets', () => {
    const srcRoot = path.join(process.cwd(), 'src');
    const forbidden =
      /(?:import\s+[^;]*?from\s*|import\s*\(\s*)['"][^'"]*evals\/(?:harness|datasets|judge)/;
    const offenders = listSourceFiles(srcRoot).filter((file) =>
      forbidden.test(fs.readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
