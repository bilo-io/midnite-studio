import type { ScienceTableCellValue } from '@midnite/studio-shared';

export type TableFormat = 'csv' | 'tsv' | 'json';

export type ParsedTable = {
  ok: true;
  columns: string[];
  rows: ScienceTableCellValue[][];
};

export type TableParseError = {
  ok: false;
  message: string;
};

export type TableParseResult = ParsedTable | TableParseError;

export const TABLE_MAX_COLUMNS = 64;
export const TABLE_MAX_ROWS = 10_000;

const NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/** Converts a raw text cell into a number when finite, `null` when empty, or keeps the string. */
export function coerceCellValue(raw: string): ScienceTableCellValue {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  if (NUMBER_RE.test(trimmed)) {
    const n = Number(trimmed);
    if (Number.isFinite(n)) return n;
  }
  return raw;
}

/**
 * Parses RFC-4180 CSV or TSV text into rectangular rows with numeric auto-coercion.
 * Handles quoted fields, escaped quotes (`""`), embedded delimiters/newlines, and CRLF/LF.
 */
export function parseDelimited(text: string, delimiter: ',' | '\t'): TableParseResult {
  const input = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldQuoted = false;

  const pushField = () => {
    row.push(field);
    field = '';
    fieldQuoted = false;
  };
  const pushRow = () => {
    pushField();
    // Skip completely empty trailing lines.
    if (row.length === 1 && row[0] === '' && !fieldQuoted) {
      row = [];
      return;
    }
    records.push(row);
    row = [];
  };

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field === '') {
      inQuotes = true;
      fieldQuoted = true;
    } else if (ch === delimiter) {
      pushField();
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1;
      pushRow();
    } else if (ch === '\n') {
      pushRow();
    } else {
      field += ch;
    }
  }

  if (inQuotes) return { ok: false, message: 'Malformed table: unterminated quoted field' };
  if (field !== '' || row.length > 0 || fieldQuoted) pushRow();
  if (records.length === 0) return { ok: false, message: 'Table file is empty' };

  const rawHeader = records[0]!;
  let width = rawHeader.length;
  for (let r = 1; r < records.length; r += 1) {
    if (records[r]!.length > width) width = records[r]!.length;
  }
  if (width === 0) return { ok: false, message: 'Table has no columns' };
  if (width > TABLE_MAX_COLUMNS) return { ok: false, message: `Too many columns (max ${TABLE_MAX_COLUMNS})` };

  const body = records.slice(1);
  if (body.length > TABLE_MAX_ROWS) return { ok: false, message: `Too many rows (max ${TABLE_MAX_ROWS})` };

  const columns: string[] = [];
  for (let c = 0; c < width; c += 1) {
    const name = (rawHeader[c] ?? '').trim();
    columns.push((name === '' ? `col_${c + 1}` : name).slice(0, 60));
  }

  const rows: ScienceTableCellValue[][] = body.map((r) => {
    const out: ScienceTableCellValue[] = new Array(width);
    for (let c = 0; c < width; c += 1) {
      out[c] = c < r.length ? coerceCellValue(r[c]!) : null;
    }
    return out;
  });

  return { ok: true, columns, rows };
}

function coerceJsonValue(value: unknown): ScienceTableCellValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'string') return coerceCellValue(value);
  if (typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/** Parses a JSON array of objects or array of arrays into columns and rows. */
export function parseJsonTable(text: string): TableParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { ok: false, message: `Invalid JSON: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { ok: false, message: 'JSON table must be a non-empty array of objects or rows' };
  }

  if (Array.isArray(parsed[0])) {
    const matrix = parsed as unknown[][];
    const firstIsHeader = matrix[0]!.every((v) => typeof v === 'string' && v.trim() !== '');
    const headerRow = firstIsHeader ? (matrix[0] as string[]) : null;
    const dataRows = firstIsHeader ? matrix.slice(1) : matrix;
    if (dataRows.length > TABLE_MAX_ROWS) return { ok: false, message: `Too many rows (max ${TABLE_MAX_ROWS})` };

    let width = headerRow ? headerRow.length : 0;
    for (const r of dataRows) {
      if (!Array.isArray(r)) return { ok: false, message: 'Malformed JSON: expected every entry to be an array' };
      if (r.length > width) width = r.length;
    }
    if (width === 0) return { ok: false, message: 'Table has no columns' };
    if (width > TABLE_MAX_COLUMNS) return { ok: false, message: `Too many columns (max ${TABLE_MAX_COLUMNS})` };

    const columns = Array.from({ length: width }, (_, i) => (headerRow?.[i]?.trim() || `col_${i + 1}`).slice(0, 60));
    const rows = dataRows.map((r) => Array.from({ length: width }, (_, i) => (i < r.length ? coerceJsonValue(r[i]) : null)));
    return { ok: true, columns, rows };
  }

  if (typeof parsed[0] === 'object' && parsed[0] !== null) {
    if (parsed.length > TABLE_MAX_ROWS) return { ok: false, message: `Too many rows (max ${TABLE_MAX_ROWS})` };
    const columns: string[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        return { ok: false, message: 'Malformed JSON: expected every entry to be an object' };
      }
      for (const key of Object.keys(item)) {
        const name = (key.trim() === '' ? `col_${columns.length + 1}` : key.trim()).slice(0, 60);
        if (!seen.has(name)) {
          seen.add(name);
          columns.push(name);
        }
      }
    }
    if (columns.length === 0) return { ok: false, message: 'Table has no columns' };
    if (columns.length > TABLE_MAX_COLUMNS) return { ok: false, message: `Too many columns (max ${TABLE_MAX_COLUMNS})` };

    const rows = (parsed as Record<string, unknown>[]).map((obj) => columns.map((col) => coerceJsonValue(obj[col])));
    return { ok: true, columns, rows };
  }

  return { ok: false, message: 'JSON table must be an array of objects or arrays' };
}

/** Parses CSV, TSV, or JSON table text by format. */
export function parseTable(text: string, format: TableFormat): TableParseResult {
  switch (format) {
    case 'csv':
      return parseDelimited(text, ',');
    case 'tsv':
      return parseDelimited(text, '\t');
    case 'json':
      return parseJsonTable(text);
  }
}

function escapeCsvField(value: ScienceTableCellValue): string {
  if (value === null) return '';
  const s = String(value);
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

/** Serializes columns and rows into RFC-4180 CSV text for export or clipboard copy. */
export function toCsv(columns: readonly string[], rows: readonly (readonly ScienceTableCellValue[])[]): string {
  const header = columns.map((c) => escapeCsvField(c)).join(',');
  const body = rows.map((row) => columns.map((_, i) => escapeCsvField(row[i] ?? null)).join(','));
  return [header, ...body].join('\n');
}

export type NumericStats = {
  n: number;
  sum: number;
  mean: number;
  median: number;
  std: number;
  min: number;
  max: number;
};

/** Extracts finite numeric entries from a mixed array, ignoring `null` and non-numeric values. */
export function finiteNumbers(values: readonly unknown[]): number[] {
  const out: number[] = [];
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v)) out.push(v);
  }
  return out;
}

/** Computes summary statistics for numeric entries in a column, or `null` when there are none. */
export function computeNumericStats(values: readonly unknown[]): NumericStats | null {
  const nums = finiteNumbers(values);
  const n = nums.length;
  if (n === 0) return null;

  let sum = 0;
  let min = nums[0]!;
  let max = nums[0]!;
  for (const x of nums) {
    sum += x;
    if (x < min) min = x;
    if (x > max) max = x;
  }
  const mean = sum / n;

  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(n / 2);
  const median = n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;

  let variance = 0;
  if (n > 1) {
    for (const x of nums) {
      const d = x - mean;
      variance += d * d;
    }
    variance /= n - 1;
  }
  const std = Math.sqrt(variance);

  return { n, sum, mean, median, std, min, max };
}
