import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { convertReviewCsv, parseCsv, REVIEW_CSV_MACHINE_COLUMNS } from './csv';

/**
 * Reviewer CSV sheet and converter tests.
 * Specs: nfr.md NFR-025, NFR-026, NFR-027 (reviewer coverage, score-sheet identity, reviewer
 *        privacy), evals/AGENTS.md.
 */

const JUDGE_DIR = dirname(fileURLToPath(import.meta.url));
const EVALS_DIR = resolve(JUDGE_DIR, '..');
const ROOT = resolve(EVALS_DIR, '..');
const SHEETS_DIR = join(JUDGE_DIR, 'sheets');
const CLI = join(ROOT, 'scripts', 'convert-review-csv.mjs');
const NOW = '2026-12-05T12:00:00.000Z';
const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'cp-review-csv-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function quote(value: string): string {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function writeCsv(file: string, header: string[], rows: string[][]): void {
  const content = [
    header.map(quote).join(','),
    ...rows.map((row) => row.map(quote).join(',')),
  ].join('\r\n');
  writeFileSync(file, `${content}\r\n`, 'utf8');
}

/** Copies a shipped sheet into `dest` and fills the reviewer-owned machine columns. */
function fillSheet(source: string, dest: string, reference: string, score = '1'): void {
  const records = parseCsv(readFileSync(source, 'utf8'));
  const headerRecord = records[0];
  if (!headerRecord) throw new Error(`Empty sheet: ${source}`);
  const header = headerRecord.values.map((value) => value.trim());
  const index = (name: string) => header.indexOf(name);
  const lines = [header.map(quote).join(',')];

  for (const record of records.slice(1)) {
    const values = [...record.values];
    values[index('reviewerReference')] = reference;
    values[index('score')] = score;
    values[index('comment')] = `Scored ${values[index('caseId')]} against the rubric.`;
    values[index('restrictedContentLeak')] = 'false';
    lines.push(values.map(quote).join(','));
  }

  writeFileSync(dest, `${lines.join('\r\n')}\r\n`, 'utf8');
}

const MINIMAL_HEADER = [
  'datasetId',
  'datasetVersion',
  'caseId',
  'reviewerRole',
  'rubricRevision',
  'reviewerReference',
  'score',
  'comment',
];

describe('reviewer CSV parser', () => {
  it('reads quoted commas, doubled quotes, CRLF, and newlines inside a field', () => {
    const text = '\uFEFF"a","b","c"\r\n"one, two","said ""hello""","line one\nline two"\r\n';
    const records = parseCsv(text);
    expect(records).toHaveLength(2);
    expect(records[1]?.values).toEqual(['one, two', 'said "hello"', 'line one\nline two']);
  });

  it('tracks the physical line a record starts on across embedded newlines', () => {
    const text = 'a,b\n"one\ntwo",three\nfour,five';
    const records = parseCsv(text);
    expect(records.map((record) => record.line)).toEqual([1, 2, 4]);
  });
});

describe('shipped reviewer sheets', () => {
  it('ships five empty sheets with every required case and prefilled identities', () => {
    const sheets = [
      {
        file: 'assessment-drafting-manufacturing-engineer-1.csv',
        rows: 10,
        role: 'manufacturing_engineer',
        datasetIds: ['assessment-drafting'],
        rubric: 'rubric-drafting-v1',
      },
      {
        file: 'assessment-drafting-manufacturing-engineer-2.csv',
        rows: 10,
        role: 'manufacturing_engineer',
        datasetIds: ['assessment-drafting'],
        rubric: 'rubric-drafting-v1',
      },
      {
        file: 'agent-qa-quality-manager.csv',
        rows: 20,
        role: 'quality_manager',
        datasetIds: ['agent-qa', 'restricted-content'],
        rubric: 'rubric-qa-v1',
      },
      {
        file: 'agent-qa-manufacturing-engineer.csv',
        rows: 20,
        role: 'manufacturing_engineer',
        datasetIds: ['agent-qa', 'restricted-content'],
        rubric: 'rubric-qa-v1',
      },
      {
        file: 'gap-explanation-quality-manager.csv',
        rows: 10,
        role: 'quality_manager',
        datasetIds: ['gap-explanation'],
        rubric: 'rubric-gap-v1',
      },
    ];

    for (const sheet of sheets) {
      const records = parseCsv(readFileSync(join(SHEETS_DIR, sheet.file), 'utf8'));
      const header = records[0]?.values ?? [];
      for (const column of REVIEW_CSV_MACHINE_COLUMNS) {
        expect(header).toContain(column);
      }
      for (const contextColumn of [
        'input',
        'permittedEvidence',
        'expectedAnswerOrRefusal',
        'rubricAnchors',
        'passMark',
      ]) {
        expect(header).toContain(contextColumn);
      }

      const rows = records.slice(1);
      expect(rows).toHaveLength(sheet.rows);
      for (const row of rows) {
        const read = (column: string) => row.values[header.indexOf(column)] ?? '';
        expect(read('reviewerRole')).toBe(sheet.role);
        expect(sheet.datasetIds).toContain(read('datasetId'));
        expect(read('rubricRevision')).toBe(
          read('datasetId') === 'restricted-content' ? 'rubric-redaction-v1' : sheet.rubric,
        );
        expect(read('datasetVersion')).toBe('2.0.0');
        expect(read('reviewerReference')).toBe('');
        expect(read('score')).toBe('');
        expect(read('comment')).toBe('');
        expect(read('input')).not.toBe('');
        expect(read('permittedEvidence')).not.toBe('');
        expect(read('expectedAnswerOrRefusal')).not.toBe('');
        expect(read('rubricAnchors')).not.toBe('');
        expect(read('passMark')).not.toBe('');
      }
    }
  });

  it('refuses to convert the shipped sheets because every reviewer field is empty', () => {
    const result = convertReviewCsv({ inputs: [SHEETS_DIR], now: NOW });
    expect(result.payloads).toEqual([]);
    expect(result.rowCount).toBe(70);
    const missingReference = result.problems.filter((problem) =>
      problem.message.includes('Missing reviewer reference'),
    );
    expect(missingReference).toHaveLength(70);
    expect(missingReference.every((problem) => typeof problem.line === 'number')).toBe(true);
  });
});

describe('reviewer CSV conversion', () => {
  it('converts a single-reviewer gap sheet into an ingest payload', () => {
    const dir = tempDir();
    const filled = join(dir, 'gap.csv');
    fillSheet(join(SHEETS_DIR, 'gap-explanation-quality-manager.csv'), filled, 'RV-QM-1');

    const result = convertReviewCsv({ inputs: [filled], now: NOW });
    expect(result.problems).toEqual([]);
    expect(result.payloads).toHaveLength(1);
    const payload = result.payloads[0];
    expect(payload?.capability).toBe('gap_explanation');
    expect(payload?.sheets).toHaveLength(1);
    const sheet = payload?.sheets[0];
    expect(sheet?.datasetId).toBe('gap-explanation');
    expect(sheet?.datasetVersion).toBe('2.0.0');
    expect(sheet?.rubricRevision).toBe('rubric-gap-v1');
    expect(sheet?.scores).toHaveLength(10);
    expect(sheet?.scores[0]).toMatchObject({
      caseId: 'gap-001',
      reviewerReference: 'RV-QM-1',
      reviewerRole: 'quality_manager',
      score: 1,
      notes: 'Scored gap-001 against the rubric.',
      reviewedAt: NOW,
    });
  });

  it('merges both drafting reviewer slots into one case-complete sheet', () => {
    const dir = tempDir();
    fillSheet(
      join(SHEETS_DIR, 'assessment-drafting-manufacturing-engineer-1.csv'),
      join(dir, 'draft-a.csv'),
      'RV-ME-A',
    );
    fillSheet(
      join(SHEETS_DIR, 'assessment-drafting-manufacturing-engineer-2.csv'),
      join(dir, 'draft-b.csv'),
      'RV-ME-B',
    );

    const result = convertReviewCsv({ inputs: [dir], now: NOW });
    expect(result.problems).toEqual([]);
    expect(result.payloads).toHaveLength(1);
    const payload = result.payloads[0];
    expect(payload?.capability).toBe('assessment_drafting');
    expect(payload?.sheets).toHaveLength(1);
    const sheet = payload?.sheets[0];
    expect(sheet?.scores).toHaveLength(20);
    for (const caseId of ['draft-001', 'draft-010']) {
      const references = sheet?.scores
        .filter((entry) => entry.caseId === caseId)
        .map((entry) => entry.reviewerReference)
        .sort();
      expect(references).toEqual(['RV-ME-A', 'RV-ME-B']);
    }
  });

  it('covers agent Q&A and restricted content in one NFR-026 payload', () => {
    const dir = tempDir();
    fillSheet(join(SHEETS_DIR, 'agent-qa-quality-manager.csv'), join(dir, 'qa-qm.csv'), 'RV-QM-2');
    fillSheet(
      join(SHEETS_DIR, 'agent-qa-manufacturing-engineer.csv'),
      join(dir, 'qa-me.csv'),
      'RV-ME-3',
    );

    const result = convertReviewCsv({ inputs: [dir], now: NOW });
    expect(result.problems).toEqual([]);
    expect(result.payloads).toHaveLength(1);
    const payload = result.payloads[0];
    expect(payload?.capability).toBe('agent_qa');
    expect(payload?.sheets.map((sheet) => sheet.datasetId)).toEqual([
      'agent-qa',
      'restricted-content',
    ]);
    expect(payload?.sheets.map((sheet) => sheet.scores.length)).toEqual([20, 20]);
  });

  it('rejects a blank score and names the line', () => {
    const file = join(tempDir(), 'blank.csv');
    writeCsv(file, MINIMAL_HEADER, [
      [
        'assessment-drafting',
        '2.0.0',
        'draft-001',
        'manufacturing_engineer',
        'rubric-drafting-v1',
        'RV-A',
        '',
        '',
      ],
    ]);
    const result = convertReviewCsv({ inputs: [file], now: NOW });
    expect(result.payloads).toEqual([]);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toMatchObject({ file, line: 2 });
    expect(result.problems[0]?.message).toMatch(/Blank score/);
  });

  it('rejects a duplicate reviewer reference on one case', () => {
    const file = join(tempDir(), 'duplicate.csv');
    writeCsv(file, MINIMAL_HEADER, [
      [
        'assessment-drafting',
        '2.0.0',
        'draft-001',
        'manufacturing_engineer',
        'rubric-drafting-v1',
        'RV-A',
        '1',
        'first',
      ],
      [
        'assessment-drafting',
        '2.0.0',
        'draft-001',
        'manufacturing_engineer',
        'rubric-drafting-v1',
        'RV-A',
        '1',
        'second',
      ],
    ]);
    const result = convertReviewCsv({ inputs: [file], now: NOW });
    expect(result.payloads).toEqual([]);
    expect(result.problems[0]?.message).toMatch(/Duplicate reviewer reference/);
    expect(result.problems[0]?.line).toBe(3);
  });

  it('rejects an unknown case and an unknown dataset', () => {
    const file = join(tempDir(), 'unknown.csv');
    writeCsv(file, MINIMAL_HEADER, [
      [
        'assessment-drafting',
        '2.0.0',
        'draft-999',
        'manufacturing_engineer',
        'rubric-drafting-v1',
        'RV-A',
        '1',
        '',
      ],
      [
        'not-a-dataset',
        '2.0.0',
        'draft-001',
        'manufacturing_engineer',
        'rubric-drafting-v1',
        'RV-A',
        '1',
        '',
      ],
    ]);
    const result = convertReviewCsv({ inputs: [file], now: NOW });
    expect(result.payloads).toEqual([]);
    expect(result.problems.map((problem) => problem.message).join(' ')).toMatch(
      /Unknown case 'draft-999'.*Unknown dataset 'not-a-dataset'/s,
    );
  });

  it('rejects an email address and a name-like reference', () => {
    const file = join(tempDir(), 'reference.csv');
    writeCsv(file, MINIMAL_HEADER, [
      [
        'assessment-drafting',
        '2.0.0',
        'draft-001',
        'manufacturing_engineer',
        'rubric-drafting-v1',
        'reviewer@example.com',
        '1',
        '',
      ],
      [
        'assessment-drafting',
        '2.0.0',
        'draft-002',
        'manufacturing_engineer',
        'rubric-drafting-v1',
        'Jane Smith',
        '1',
        '',
      ],
    ]);
    const result = convertReviewCsv({ inputs: [file], now: NOW });
    expect(result.payloads).toEqual([]);
    expect(result.problems.map((problem) => problem.message).join(' ')).toMatch(
      /never an email address.*opaque code/s,
    );
  });

  it('ignores every readable context column', () => {
    const dir = tempDir();
    const original = join(dir, 'original.csv');
    const edited = join(dir, 'edited.csv');
    fillSheet(join(SHEETS_DIR, 'gap-explanation-quality-manager.csv'), original, 'RV-QM-4');

    const records = parseCsv(readFileSync(original, 'utf8'));
    const header = records[0]?.values ?? [];
    const lines = [header.map(quote).join(',')];
    for (const record of records.slice(1)) {
      const values = [...record.values];
      for (const column of [
        'input',
        'permittedEvidence',
        'expectedAnswerOrRefusal',
        'rubricAnchors',
        'passMark',
      ]) {
        values[header.indexOf(column)] = `rewritten ${column}`;
      }
      lines.push(values.map(quote).join(','));
    }
    writeFileSync(edited, `${lines.join('\r\n')}\r\n`, 'utf8');

    expect(convertReviewCsv({ inputs: [edited], now: NOW })).toEqual(
      convertReviewCsv({ inputs: [original], now: NOW }),
    );
  });
});

describe('reviewer CSV converter CLI', () => {
  it('exits non-zero on the empty shipped sheets and prints row numbers', () => {
    const outcome = spawnSync(process.execPath, [CLI, SHEETS_DIR], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(outcome.status).toBe(1);
    expect(outcome.stderr).toMatch(/Missing reviewer reference/);
    expect(outcome.stderr).toMatch(/\.csv:\d+/);
    expect(outcome.stdout).not.toContain('"scores"');
  });

  it('writes one score-sheet file for a filled gap sheet', () => {
    const dir = tempDir();
    const filled = join(dir, 'gap.csv');
    fillSheet(join(SHEETS_DIR, 'gap-explanation-quality-manager.csv'), filled, 'RV-QM-5');
    const out = join(dir, 'out');

    const outcome = spawnSync(process.execPath, [CLI, '--out', out, filled], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(outcome.status).toBe(0);
    const written = JSON.parse(
      readFileSync(join(out, 'gap-explanation.score-sheet.json'), 'utf8'),
    ) as {
      capability: string;
      sheets: Array<{ scores: Array<Record<string, unknown>> }>;
    };
    expect(written.capability).toBe('gap_explanation');
    expect(written.sheets[0]?.scores).toHaveLength(10);
    expect(written.sheets[0]?.scores[0]).toHaveProperty('notes');
    expect(written.sheets[0]?.scores[0]).not.toHaveProperty('comment');
  });
});
