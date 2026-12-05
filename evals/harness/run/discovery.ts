import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { DatasetManifest } from '../types';

/**
 * Golden-set discovery for the evaluation CLI.
 * A dataset exists only as a directory under `evals/datasets/` with a `manifest.json`;
 * anything else in that tree is ignored rather than guessed at.
 * Specs: NFR-025, NFR-026, NFR-027, NFR-034, evals/AGENTS.md.
 */

export interface DatasetLocation {
  /** `datasetId` declared by the manifest, not the directory name. */
  datasetId: string;
  datasetDir: string;
  manifest: DatasetManifest;
}

/**
 * Discover every dataset directory in stable `datasetId` order so a run is reproducible and
 * two runs on the same checkout print the same table.
 */
export function discoverDatasets(datasetsRoot: string): DatasetLocation[] {
  const entries = readdirSync(datasetsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const datasetDir = join(datasetsRoot, entry.name);
      const manifestPath = join(datasetDir, 'manifest.json');
      let manifest: DatasetManifest;
      try {
        if (!statSync(manifestPath).isFile()) {
          throw new Error('manifest.json is not a file');
        }
        manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as DatasetManifest;
      } catch (error) {
        throw new Error(
          `Dataset directory '${datasetDir}' has no readable manifest.json: ${(error as Error).message}`,
        );
      }
      if (typeof manifest.datasetId !== 'string' || manifest.datasetId.length === 0) {
        throw new Error(`Manifest at '${manifestPath}' does not declare a datasetId.`);
      }
      return { datasetId: manifest.datasetId, datasetDir, manifest };
    });

  return entries.sort((a, b) => a.datasetId.localeCompare(b.datasetId));
}
