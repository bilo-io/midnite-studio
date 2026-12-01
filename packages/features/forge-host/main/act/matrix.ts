/**
 * `strategy.matrix` expansion for the workflow reader (Phase 119 Theme D). Reads the matrix out of a job's
 * body lines (already comment-stripped, blank-free) and expands it the way GitHub does: the cross product
 * of the list-valued keys, minus `exclude` rows, plus `include` rows (an include that only adds keys to an
 * existing combination extends it; one that matches none becomes its own combination).
 *
 * Like the reader around it this is not a YAML parser. A matrix it cannot read statically (an expression
 * such as `${{ fromJSON(...) }}`, a nested value) yields `null`: the job is then listed once, unexpanded.
 * Values are kept as the strings they were written as.
 */

export type MatrixCell = Record<string, string>;

/** Past this many combinations the matrix is left unexpanded: a list of hundreds is not a "Run here" menu. */
export const MATRIX_CELL_LIMIT = 64;

const indentOf = (line: string): number => line.length - line.trimStart().length;

const unquote = (v: string): string => {
  const t = v.trim();
  return t.length >= 2 && (t[0] === '"' || t[0] === "'") && t[t.length - 1] === t[0] ? t.slice(1, -1) : t;
};

const scalar = (v: string): string | null => {
  const t = unquote(v.trim());
  return t === '' || t.startsWith('${{') || t.startsWith('[') || t.startsWith('{') ? null : t;
};

function flowValues(v: string): string[] | null {
  const items = v
    .trim()
    .slice(1, -1)
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const item of items) {
    const s = scalar(item);
    if (s === null) return null;
    out.push(s);
  }
  return out;
}

/** The children of `lines[from]`'s block: every following line deeper than `parentIndent`, with where they stop. */
function block(lines: readonly string[], from: number, parentIndent: number): { body: string[]; next: number } {
  let i = from;
  while (i < lines.length && indentOf(lines[i]!) > parentIndent) i += 1;
  return { body: lines.slice(from, i), next: i };
}

/** `- a: 1` followed by `  b: 2` continuation lines → one mapping per `-` item. */
function mappingList(body: readonly string[]): MatrixCell[] | null {
  const rows: MatrixCell[] = [];
  let row: MatrixCell | null = null;
  for (const raw of body) {
    let text = raw.trim();
    if (text.startsWith('-')) {
      row = {};
      rows.push(row);
      text = text.slice(1).trim();
      if (text === '') continue;
    }
    if (!row) return null;
    const m = /^([\w-]+):\s*(.*)$/.exec(text);
    if (!m) return null;
    const v = scalar(m[2]!);
    if (v === null) return null;
    row[m[1]!] = v;
  }
  return rows;
}

type Spec = { axes: [string, string[]][]; include: MatrixCell[]; exclude: MatrixCell[] };

/** The matrix under a job's `strategy:`, or `null` when there is none or it cannot be read statically. */
export function parseMatrix(body: readonly string[]): Spec | null {
  const sAt = body.findIndex((l) => /^\s*strategy:\s*$/.test(l));
  if (sAt < 0) return null;
  const sIndent = indentOf(body[sAt]!);
  const strategy = block(body, sAt + 1, sIndent).body;
  const mAt = strategy.findIndex((l) => /^\s*matrix:\s*$/.test(l));
  if (mAt < 0) return null;
  const mIndent = indentOf(strategy[mAt]!);
  const matrix = block(strategy, mAt + 1, mIndent).body;
  if (matrix.length === 0) return null;
  const keyIndent = indentOf(matrix[0]!);
  const spec: Spec = { axes: [], include: [], exclude: [] };
  for (let i = 0; i < matrix.length; ) {
    const line = matrix[i]!;
    const m = /^([\w-]+):\s*(.*)$/.exec(line.trim());
    if (indentOf(line) !== keyIndent || !m) return null;
    const [, key, raw] = m as unknown as [string, string, string];
    const child = block(matrix, i + 1, keyIndent);
    i = child.next;
    if (key === 'include' || key === 'exclude') {
      const rows = raw.trim() === '' ? mappingList(child.body) : null;
      if (!rows) return null;
      spec[key].push(...rows);
    } else if (raw.trim().startsWith('[') && raw.trim().endsWith(']')) {
      const values = flowValues(raw);
      if (!values) return null;
      spec.axes.push([key, values]);
    } else if (raw.trim() === '') {
      const values: string[] = [];
      for (const item of child.body) {
        const im = /^-\s*(.*)$/.exec(item.trim());
        const v = im ? scalar(im[1]!) : null;
        if (v === null) return null;
        values.push(v);
      }
      spec.axes.push([key, values]);
    } else return null; // `os: ${{ fromJSON(...) }}` or a bare scalar
  }
  return spec;
}

const matches = (cell: MatrixCell, pattern: MatrixCell): boolean => Object.entries(pattern).every(([k, v]) => cell[k] === v);

/** The combinations of a matrix, in declaration order; `[]` when it has none (so the job is listed once). */
export function expandMatrix(spec: Spec): MatrixCell[] {
  let cells: MatrixCell[] = spec.axes.length > 0 ? [{}] : [];
  for (const [key, values] of spec.axes) {
    cells = cells.flatMap((cell) => values.map((v) => ({ ...cell, [key]: v })));
    if (cells.length > MATRIX_CELL_LIMIT * 4) return [];
  }
  cells = cells.filter((cell) => !spec.exclude.some((ex) => matches(cell, ex)));
  const extra: MatrixCell[] = [];
  for (const inc of spec.include) {
    // GitHub adds an include's keys to every combination whose original axis values it matches, never overwriting one.
    const axisKeys = new Set(spec.axes.map(([k]) => k));
    const onAxes = Object.fromEntries(Object.entries(inc).filter(([k]) => axisKeys.has(k)));
    const hits = cells.filter((cell) => Object.keys(onAxes).length > 0 && matches(cell, onAxes));
    if (hits.length === 0) extra.push({ ...inc });
    else
      for (const cell of hits)
        for (const [k, v] of Object.entries(inc)) if (!axisKeys.has(k) && !(k in cell)) cell[k] = v;
  }
  const all = [...cells, ...extra];
  return all.length > MATRIX_CELL_LIMIT ? [] : all;
}

/** `${{ matrix.key }}` replaced from a cell; an unknown key is left as written. */
export function substituteMatrix(text: string, cell: MatrixCell): string {
  return text.replace(/\$\{\{\s*matrix\.([\w-]+)\s*\}\}/g, (whole, key: string) => cell[key] ?? whole);
}

/** The label a cell goes by: its values, in key order. */
export const matrixLabel = (cell: MatrixCell): string => Object.values(cell).join(', ');
