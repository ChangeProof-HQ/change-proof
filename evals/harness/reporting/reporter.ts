import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { SuiteEvaluationResult } from '../types';

/**
 * Persists evaluation result artifacts with full reproducibility metadata.
 */
export function writeSuiteReport(
  resultsDir: string,
  result: SuiteEvaluationResult,
): string {
  const safeTimestamp = result.timestamp.replace(/[:.]/g, '-');
  const filePath = join(resultsDir, `${result.datasetId}-${safeTimestamp}.json`);
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  return filePath;
}
