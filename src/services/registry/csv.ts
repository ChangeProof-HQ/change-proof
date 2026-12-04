import type { CsvImportRawRow } from './types';

/**
 * Minimal RFC-4180 CSV reader for registry imports (FEAT-009).
 * Handles quoted fields, escaped quotes, embedded commas and newlines, CRLF,
 * and a UTF-8 BOM. It throws on malformed input so the caller can report a
 * single validation failure before any row is written.
 */

export interface ParsedCsv {
  headers: string[];
  rows: CsvImportRawRow[];
}

/** Normalizes a header to lower camel case: "Part Number" -> "partNumber". */
export function normalizeHeader(header: string): string {
  const cleaned = header.trim().replace(/^\uFEFF/, '');
  // An already-camelCase header must keep its capitals; splitting it would
  // collapse "partNumber" to "partnumber".
  if (/^[A-Za-z][A-Za-z0-9]*$/.test(cleaned) && /[A-Z]/.test(cleaned.slice(1))) {
    return cleaned.charAt(0).toLowerCase() + cleaned.slice(1);
  }
  const words = cleaned.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (words.length === 0) {
    return '';
  }
  return words
    .map((word, index) =>
      index === 0 ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
    )
    .join('');
}

export function parseCsv(text: string): ParsedCsv {
  const records: Array<{ line: number; fields: string[] }> = [];
  let fields: string[] = [];
  let field = '';
  let inQuotes = false;
  let line = 1;
  let recordStartLine = 1;

  const pushField = (): void => {
    fields.push(field);
    field = '';
  };

  const pushRecord = (): void => {
    pushField();
    const hasContent = fields.some((value) => value.trim().length > 0);
    if (hasContent) {
      records.push({ line: recordStartLine, fields });
    }
    fields = [];
    recordStartLine = line;
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (char === '\n') {
          line += 1;
        }
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      pushField();
    } else if (char === '\r') {
      if (text[index + 1] === '\n') {
        index += 1;
      }
      line += 1;
      pushRecord();
    } else if (char === '\n') {
      line += 1;
      pushRecord();
    } else {
      field += char;
    }
  }

  if (inQuotes) {
    throw new Error(
      `CSV is malformed: an opened quote is not closed near line ${recordStartLine}.`,
    );
  }

  if (field.length > 0 || fields.length > 0) {
    pushRecord();
  }

  const headerRecord = records.shift();
  if (!headerRecord) {
    throw new Error('CSV is empty: a header row is required.');
  }

  const headers = headerRecord.fields.map(normalizeHeader);
  if (headers.some((header) => header.length === 0)) {
    throw new Error('CSV header contains an empty column name.');
  }
  const duplicateHeader = headers.find((header, index) => headers.indexOf(header) !== index);
  if (duplicateHeader) {
    throw new Error(`CSV header contains the duplicate column "${duplicateHeader}".`);
  }

  const rows: CsvImportRawRow[] = [];
  for (const record of records) {
    if (record.fields.length !== headers.length) {
      throw new Error(
        `CSV row ${record.line} has ${record.fields.length} columns; the header has ${headers.length}.`,
      );
    }
    const values: Record<string, string> = {};
    headers.forEach((header, index) => {
      values[header] = (record.fields[index] ?? '').trim();
    });
    rows.push({ row: record.line, values });
  }

  return { headers, rows };
}

/**
 * Resolves a row value by canonical field name, honoring an optional mapping
 * from canonical field to CSV column. Returns an empty string when absent.
 */
export function readMappedValue(
  row: CsvImportRawRow,
  canonicalField: string,
  columnMapping?: Record<string, string>,
): string {
  const mapped = columnMapping?.[canonicalField];
  if (mapped) {
    return row.values[normalizeHeader(mapped)] ?? '';
  }
  return row.values[canonicalField] ?? '';
}
