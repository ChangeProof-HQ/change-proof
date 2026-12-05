import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EvalCapability, ReviewerRole } from '../harness/types';
import { HumanScoreEntrySchema, ingestHumanScoreSheet, type HumanScoreEntry } from './protocol.ts';

/**
 * Reviewer CSV sheets and the CSV-to-score-sheet conversion.
 * Specs: nfr.md NFR-025..NFR-027 (reviewer coverage, score-sheet identity, reviewer
 *        privacy), NFR-034, evals/AGENTS.md.
 *
 * A pilot reviewer fills one CSV per capability and reviewer slot. The machine columns carry the
 * identity and score fields the judge protocol validates; the readable context columns exist for
 * the reviewer only and are never read by the converter. Converting a filled CSV yields the
 * `capability` + `sheets` body that `ingestEvaluationScores` accepts; the reviewer reference stays
 * in that local payload and never enters an EvaluationRun.
 */

const JUDGE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DATASETS_DIR = path.resolve(JUDGE_DIR, '..', 'datasets');

/** Machine-readable columns. Only these reach the score sheet. */
export const REVIEW_CSV_MACHINE_COLUMNS = [
  'datasetId',
  'datasetVersion',
  'caseId',
  'reviewerRole',
  'rubricRevision',
  'reviewerReference',
  'score',
  'restrictedContentLeak',
  'comment',
] as const;

/** Context columns for the reviewer. The converter deliberately ignores every one of them. */
export const REVIEW_CSV_CONTEXT_COLUMNS = [
  'input',
  'permittedEvidence',
  'expectedAnswerOrRefusal',
  'rubricAnchors',
  'passMark',
] as const;

export const REVIEW_CSV_COLUMNS = [
  ...REVIEW_CSV_MACHINE_COLUMNS,
  ...REVIEW_CSV_CONTEXT_COLUMNS,
] as const;

const REQUIRED_MACHINE_COLUMNS = [
  'datasetId',
  'datasetVersion',
  'caseId',
  'reviewerRole',
  'rubricRevision',
  'reviewerReference',
  'score',
] as const;

/** An opaque reference is a short code, never a name or an email address. */
const REVIEWER_REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export interface ReviewCsvDataset {
  datasetId: string;
  version: string;
  capability: EvalCapability;
  reviewerRoles: ReviewerRole[];
  rubricRevision: string;
  caseIds: string[];
}

export interface CsvRecord {
  /** 1-based physical line where the record starts. */
  line: number;
  values: string[];
}

export interface CsvFile {
  file: string;
  header: string[];
  records: CsvRecord[];
}

export interface ReviewCsvProblem {
  file: string;
  line?: number;
  message: string;
}

/** One score sheet in the shape `ingestEvaluationScores` accepts. */
export interface ReviewScoreSheet {
  datasetId: string;
  datasetVersion: string;
  rubricRevision: string;
  scores: Array<{
    caseId: string;
    reviewerReference: string;
    reviewerRole: ReviewerRole;
    score: number;
    restrictedContentLeak?: boolean;
    notes?: string;
    reviewedAt: string;
  }>;
}

export type IngestEvaluationCapability = 'assessment_drafting' | 'agent_qa' | 'gap_explanation';

export interface EvaluationScoreSheetPayload {
  capability: IngestEvaluationCapability;
  sheets: ReviewScoreSheet[];
}

export interface ConvertReviewCsvOptions {
  /** Filled CSV files and/or directories of CSV files. */
  inputs: string[];
  datasetsDir?: string;
  datasets?: ReviewCsvDataset[];
  /** ISO-8601 timestamp recorded as `reviewedAt`; injectable so tests stay deterministic. */
  now?: string;
}

export interface ConversionResult {
  payloads: EvaluationScoreSheetPayload[];
  problems: ReviewCsvProblem[];
  /** Number of data rows read, excluding headers and blank lines. */
  rowCount: number;
}

interface RowCandidate {
  file: string;
  line: number;
  dataset: ReviewCsvDataset;
  entry: HumanScoreEntry;
}

const INGEST_CAPABILITY_ORDER: IngestEvaluationCapability[] = [
  'assessment_drafting',
  'agent_qa',
  'gap_explanation',
];

/**
 * Reads manifests under `evals/datasets/` so the converter can reject unknown cases and a version,
 * rubric, or role that does not belong to the dataset.
 */
export function loadReviewDatasets(datasetsDir: string = DEFAULT_DATASETS_DIR): ReviewCsvDataset[] {
  if (!fs.existsSync(datasetsDir)) {
    throw new Error(`Evaluation datasets directory not found: ${datasetsDir}`);
  }

  const datasets: ReviewCsvDataset[] = [];
  for (const entry of fs.readdirSync(datasetsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifestPath = path.join(datasetsDir, entry.name, 'manifest.json');
    if (!fs.existsSync(manifestPath)) continue;

    const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
    const datasetId = raw.datasetId;
    const version = raw.version;
    const capability = raw.capability;
    const reviewerRoles = raw.reviewerRoles;
    const rubricRevision = raw.rubricRevision;
    const cases = raw.cases;
    if (
      typeof datasetId !== 'string' ||
      typeof version !== 'string' ||
      typeof capability !== 'string' ||
      !Array.isArray(reviewerRoles) ||
      typeof rubricRevision !== 'string' ||
      !Array.isArray(cases)
    ) {
      throw new Error(`Malformed dataset manifest: ${manifestPath}`);
    }

    datasets.push({
      datasetId,
      version,
      capability: capability as EvalCapability,
      reviewerRoles: reviewerRoles as ReviewerRole[],
      rubricRevision,
      caseIds: cases.map((item) => {
        const caseRef = item as Record<string, unknown>;
        if (typeof caseRef.id !== 'string') {
          throw new Error(`Malformed case index in ${manifestPath}`);
        }
        return caseRef.id;
      }),
    });
  }

  return datasets.sort((left, right) => left.datasetId.localeCompare(right.datasetId));
}

/**
 * RFC 4180 CSV parser. Handles a UTF-8 byte-order mark, CRLF and LF line endings, quoted fields,
 * doubled quotes inside a quoted field, and newlines inside a quoted field. Returns the physical
 * line each record starts on so an invalid row can be reported by line number.
 */
export function parseCsv(text: string): CsvRecord[] {
  const input = text.replace(/^\uFEFF/, '');
  const records: CsvRecord[] = [];
  let record: string[] = [];
  let field = '';
  let inQuotes = false;
  let line = 1;
  let recordStartLine = 1;
  let hasContent = false;

  const flushRecord = () => {
    record.push(field);
    if (hasContent || record.some((value) => value.trim() !== '')) {
      records.push({ line: recordStartLine, values: record });
    }
    record = [];
    field = '';
    hasContent = false;
  };

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];

    if (inQuotes) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
        continue;
      }
      if (char === '\r') {
        if (input[index + 1] === '\n') index += 1;
        field += '\n';
        line += 1;
        continue;
      }
      if (char === '\n') {
        field += '\n';
        line += 1;
        continue;
      }
      field += char;
      continue;
    }

    if (char === '"') {
      inQuotes = true;
      hasContent = true;
      continue;
    }
    if (char === ',') {
      record.push(field);
      field = '';
      hasContent = true;
      continue;
    }
    if (char === '\r' || char === '\n') {
      if (char === '\r' && input[index + 1] === '\n') index += 1;
      flushRecord();
      line += 1;
      recordStartLine = line;
      continue;
    }
    field += char;
    hasContent = true;
  }

  if (inQuotes) {
    throw new Error('Unterminated quoted field in CSV input.');
  }
  flushRecord();
  return records;
}

function readCsvFile(file: string): CsvFile {
  const records = parseCsv(fs.readFileSync(file, 'utf8'));
  const headerRecord = records[0];
  if (!headerRecord) {
    throw new Error('The CSV is empty.');
  }
  return {
    file,
    header: headerRecord.values.map((value) => value.trim()),
    records: records.slice(1),
  };
}

function columnIndex(header: string[], column: string): number {
  const target = column.toLowerCase();
  return header.findIndex((value) => value.toLowerCase() === target);
}

/** Expands file and directory inputs to a sorted list of `.csv` files. */
export function expandCsvInputs(inputs: readonly string[]): string[] {
  const files: string[] = [];
  for (const input of inputs) {
    const resolved = path.resolve(input);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Input not found: ${input}`);
    }
    if (fs.statSync(resolved).isDirectory()) {
      for (const entry of fs.readdirSync(resolved).sort()) {
        if (entry.toLowerCase().endsWith('.csv')) {
          files.push(path.join(resolved, entry));
        }
      }
    } else {
      files.push(resolved);
    }
  }
  return files;
}

function cell(row: CsvRecord, header: string[], column: string): string {
  const index = columnIndex(header, column);
  return index === -1 ? '' : (row.values[index] ?? '').trim();
}

function parseLeakFlag(value: string): boolean | undefined | 'invalid' {
  const normalized = value.toLowerCase();
  if (normalized === '') return undefined;
  if (['true', 'yes', '1', 'y'].includes(normalized)) return true;
  if (['false', 'no', '0', 'n'].includes(normalized)) return false;
  return 'invalid';
}

function ingestCapabilityFor(capability: EvalCapability): IngestEvaluationCapability {
  // NFR-026 ingests restricted-content cases as a second sheet of the agent-QA capability.
  return capability === 'restricted_content' ? 'agent_qa' : capability;
}

/**
 * Reads filled CSV sheets, validates every row with the judge protocol, and builds the
 * `capability` + `sheets` payloads for `ingestEvaluationScores`. Any invalid row yields a problem
 * with its file and line; no partial payload is produced.
 */
export function convertReviewCsv(options: ConvertReviewCsvOptions): ConversionResult {
  const datasets = options.datasets ?? loadReviewDatasets(options.datasetsDir);
  const datasetById = new Map(datasets.map((dataset) => [dataset.datasetId, dataset]));
  const problems: ReviewCsvProblem[] = [];
  const candidates: RowCandidate[] = [];
  const now = options.now ?? new Date().toISOString();
  let rowCount = 0;

  const files = expandCsvInputs(options.inputs);
  if (files.length === 0) {
    return {
      payloads: [],
      problems: [{ file: options.inputs.join(', '), message: 'No CSV files found.' }],
      rowCount: 0,
    };
  }

  for (const file of files) {
    let csv: CsvFile;
    try {
      csv = readCsvFile(file);
    } catch (error) {
      problems.push({ file, message: (error as Error).message });
      continue;
    }

    const missing = REQUIRED_MACHINE_COLUMNS.filter(
      (column) => columnIndex(csv.header, column) === -1,
    );
    if (missing.length > 0) {
      problems.push({
        file,
        line: 1,
        message: `Missing required column(s): ${missing.join(', ')}.`,
      });
      continue;
    }

    for (const row of csv.records) {
      const values = row.values.map((value) => value.trim());
      if (values.every((value) => value === '')) continue;
      rowCount += 1;

      const datasetId = cell(row, csv.header, 'datasetId');
      const dataset = datasetById.get(datasetId);
      if (!dataset) {
        problems.push({
          file,
          line: row.line,
          message: `Unknown dataset '${datasetId || '(blank)'}'. Known datasets: ${datasets
            .map((known) => known.datasetId)
            .join(', ')}.`,
        });
        continue;
      }

      const caseId = cell(row, csv.header, 'caseId');
      if (!caseId) {
        problems.push({ file, line: row.line, message: 'Missing case id.' });
        continue;
      }
      if (!dataset.caseIds.includes(caseId)) {
        problems.push({
          file,
          line: row.line,
          message: `Unknown case '${caseId}' for dataset '${dataset.datasetId}'.`,
        });
        continue;
      }

      const datasetVersion = cell(row, csv.header, 'datasetVersion');
      if (datasetVersion !== dataset.version) {
        problems.push({
          file,
          line: row.line,
          message: `Dataset version mismatch: expected '${dataset.version}', got '${datasetVersion || '(blank)'}'.`,
        });
        continue;
      }

      const rubricRevision = cell(row, csv.header, 'rubricRevision');
      if (rubricRevision !== dataset.rubricRevision) {
        problems.push({
          file,
          line: row.line,
          message: `Rubric revision mismatch: expected '${dataset.rubricRevision}', got '${rubricRevision || '(blank)'}'.`,
        });
        continue;
      }

      const reviewerRole = cell(row, csv.header, 'reviewerRole') as ReviewerRole;
      if (!dataset.reviewerRoles.includes(reviewerRole)) {
        problems.push({
          file,
          line: row.line,
          message: `Reviewer role '${reviewerRole || '(blank)'}' is not assigned to dataset '${dataset.datasetId}'. Allowed: ${dataset.reviewerRoles.join(', ')}.`,
        });
        continue;
      }

      const reviewerReference = cell(row, csv.header, 'reviewerReference');
      if (!reviewerReference) {
        problems.push({ file, line: row.line, message: 'Missing reviewer reference.' });
        continue;
      }
      if (reviewerReference.includes('@')) {
        problems.push({
          file,
          line: row.line,
          message: 'Reviewer reference must be an opaque code, never an email address.',
        });
        continue;
      }
      if (!REVIEWER_REFERENCE_PATTERN.test(reviewerReference) || reviewerReference.length > 128) {
        problems.push({
          file,
          line: row.line,
          message:
            'Reviewer reference must be one opaque code of letters, digits, dots, dashes, or underscores, with no name or spaces.',
        });
        continue;
      }

      const scoreText = cell(row, csv.header, 'score');
      if (scoreText === '') {
        problems.push({ file, line: row.line, message: 'Blank score: every case needs a score.' });
        continue;
      }
      const score = Number(scoreText);
      if (!Number.isFinite(score) || score < 0 || score > 1) {
        problems.push({
          file,
          line: row.line,
          message: `Invalid score '${scoreText}': expected a number from 0 to 1.`,
        });
        continue;
      }

      const leakFlag = parseLeakFlag(cell(row, csv.header, 'restrictedContentLeak'));
      if (leakFlag === 'invalid') {
        problems.push({
          file,
          line: row.line,
          message: 'restrictedContentLeak must be blank, true, or false.',
        });
        continue;
      }

      const comment = cell(row, csv.header, 'comment');
      if (comment.length > 1000) {
        problems.push({ file, line: row.line, message: 'Comment exceeds 1000 characters.' });
        continue;
      }

      const entry: HumanScoreEntry = {
        datasetId: dataset.datasetId,
        datasetVersion,
        caseId,
        reviewerReference,
        reviewerRole,
        rubricRevision,
        score,
        ...(leakFlag !== undefined ? { restrictedContentLeak: leakFlag } : {}),
        ...(comment ? { notes: comment } : {}),
        reviewedAt: now,
      };

      const parsed = HumanScoreEntrySchema.safeParse(entry);
      if (!parsed.success) {
        problems.push({
          file,
          line: row.line,
          message: parsed.error.issues.map((issue) => issue.message).join(' '),
        });
        continue;
      }

      candidates.push({ file, line: row.line, dataset, entry: parsed.data });
    }
  }

  if (candidates.length === 0 && problems.length === 0) {
    problems.push({ file: files.join(', '), message: 'No reviewer rows found.' });
  }

  // Reject one reviewer scoring the same case twice before the protocol aggregation runs.
  const seen = new Map<string, RowCandidate>();
  for (const candidate of candidates) {
    const key = `${candidate.entry.datasetVersion}|${candidate.entry.caseId}|${candidate.entry.reviewerReference}`;
    const first = seen.get(key);
    if (first) {
      problems.push({
        file: candidate.file,
        line: candidate.line,
        message: `Duplicate reviewer reference '${candidate.entry.reviewerReference}' for case '${candidate.entry.caseId}'; first recorded at ${path.basename(first.file)}:${first.line}.`,
      });
    } else {
      seen.set(key, candidate);
    }
  }

  if (problems.length > 0) {
    return { payloads: [], problems, rowCount };
  }

  const entriesByCapability = new Map<EvalCapability, HumanScoreEntry[]>();
  for (const candidate of candidates) {
    const bucket = entriesByCapability.get(candidate.dataset.capability) ?? [];
    bucket.push(candidate.entry);
    entriesByCapability.set(candidate.dataset.capability, bucket);
  }

  // The protocol enforces rubric revision, authorized roles, duplicate references, and the
  // required distinct reviewers for every case. Its message names the missing coverage.
  for (const [capability, entries] of entriesByCapability) {
    try {
      ingestHumanScoreSheet(capability, entries);
    } catch (error) {
      return {
        payloads: [],
        problems: [{ file: files.join(', '), message: (error as Error).message }],
        rowCount,
      };
    }
  }

  const payloadsByCapability = new Map<IngestEvaluationCapability, Map<string, ReviewScoreSheet>>();
  for (const [capability, entries] of entriesByCapability) {
    const outputCapability = ingestCapabilityFor(capability);
    const sheets = payloadsByCapability.get(outputCapability) ?? new Map();
    payloadsByCapability.set(outputCapability, sheets);

    const datasetIds = [...new Set(entries.map((entry) => entry.datasetId))];
    for (const datasetId of datasetIds) {
      const dataset = datasetById.get(datasetId);
      if (!dataset) continue;
      const datasetEntries = entries.filter((entry) => entry.datasetId === datasetId);
      datasetEntries.sort((left, right) => {
        const caseDelta =
          dataset.caseIds.indexOf(left.caseId) - dataset.caseIds.indexOf(right.caseId);
        return caseDelta !== 0
          ? caseDelta
          : left.reviewerReference.localeCompare(right.reviewerReference);
      });

      sheets.set(datasetId, {
        datasetId,
        datasetVersion: dataset.version,
        rubricRevision: dataset.rubricRevision,
        scores: datasetEntries.map((entry) => ({
          caseId: entry.caseId,
          reviewerReference: entry.reviewerReference,
          reviewerRole: entry.reviewerRole,
          score: entry.score,
          ...(entry.restrictedContentLeak !== undefined
            ? { restrictedContentLeak: entry.restrictedContentLeak }
            : {}),
          ...(entry.notes !== undefined ? { notes: entry.notes } : {}),
          reviewedAt: entry.reviewedAt,
        })),
      });
    }
  }

  const payloads: EvaluationScoreSheetPayload[] = [];
  for (const capability of INGEST_CAPABILITY_ORDER) {
    const sheets = payloadsByCapability.get(capability);
    if (!sheets || sheets.size === 0) continue;
    payloads.push({
      capability,
      sheets: [...sheets.values()].sort((left, right) =>
        left.datasetId.localeCompare(right.datasetId),
      ),
    });
  }

  return { payloads, problems: [], rowCount };
}
