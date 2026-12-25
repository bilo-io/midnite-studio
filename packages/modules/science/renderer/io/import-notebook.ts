import { z } from 'zod';

import {
  migrateScienceNotebook,
  SCIENCE_MAX_CELLS,
  SCIENCE_NOTEBOOK_IMPORT_MAX_BYTES,
  type ScienceCell,
  type ScienceDiscipline,
  type ScienceImportFormat,
} from '@midnite/studio-shared';

import { freshCellIds, newCellId } from '../notebook-draft';

/**
 * Files into notebooks (Phase 158 Theme E). Pure text in, cells out: nothing here runs, fetches or evaluates what
 * it reads. Jupyter code arrives as fenced text inside markdown cells, never as compute cells, so opening somebody
 * else's `.ipynb` cannot run any of it.
 */

export type ImportedNotebook = { title: string; discipline: ScienceDiscipline; cells: ScienceCell[] };
export type ImportFailure = 'too-large' | 'malformed' | 'unsupported' | 'empty' | 'too-many-cells';
export type ImportResult = { ok: true; notebook: ImportedNotebook } | { ok: false; reason: ImportFailure; message: string };

const MAX_MARKDOWN = 100_000;
const MAX_COMPUTE = 20_000;
/** Longest output text kept per Jupyter cell. */
const MAX_OUTPUT = 10_000;

const fail = (reason: ImportFailure, message: string): ImportResult => ({ ok: false, reason, message });
const tooLarge = (text: string): boolean =>
  text.length > SCIENCE_NOTEBOOK_IMPORT_MAX_BYTES ||
  (text.length * 3 > SCIENCE_NOTEBOOK_IMPORT_MAX_BYTES && new TextEncoder().encode(text).length > SCIENCE_NOTEBOOK_IMPORT_MAX_BYTES);
const TOO_LARGE = fail('too-large', 'Larger than 10 MB');

const cleanTitle = (raw: string): string => raw.replace(/\s+/g, ' ').trim().slice(0, 200).trim();

/**
 * Embedded pictures become their caption: markdown cells never show a `data:` or `attachment:` image, and one is
 * often longer than a cell may be. The character classes stop at the next `[`, so a hostile file stays linear.
 */
const withoutEmbeddedImages = (text: string): string =>
  text.replace(/!\[([^\][\n]*)\]\((?:data|attachment):[^)\s[]*\)/g, (_, alt: string) => `*[Image${alt.trim() === '' ? '' : `: ${alt.trim()}`}]*`);

/** Text as markdown cells, cut at a line break where one cell cannot hold it all. */
function markdownCells(source: string): ScienceCell[] {
  const cells: ScienceCell[] = [];
  let rest = source;
  while (rest.length > MAX_MARKDOWN) {
    const nl = rest.lastIndexOf('\n', MAX_MARKDOWN);
    const cut = nl > 0 ? nl : MAX_MARKDOWN;
    cells.push({ kind: 'markdown', id: newCellId(), source: rest.slice(0, cut) });
    rest = rest.slice(cut).replace(/^\n/, '');
  }
  if (rest.trim() !== '') cells.push({ kind: 'markdown', id: newCellId(), source: rest });
  return cells;
}

/** A fence longer than any run of backticks inside `text`, so the text cannot close it. */
export function fenceFor(text: string): string {
  const longest = (text.match(/`+/g) ?? []).reduce((n, run) => Math.max(n, run.length), 0);
  return '`'.repeat(Math.max(3, longest + 1));
}

export function fenced(text: string, language = ''): string {
  const fence = fenceFor(text);
  return `${fence}${language}\n${text.replace(/\n$/, '')}\n${fence}`;
}

function finish(title: string, discipline: ScienceDiscipline, cells: ScienceCell[]): ImportResult {
  if (cells.length === 0) return fail('empty', 'There is nothing in that file to import');
  if (cells.length > SCIENCE_MAX_CELLS) return fail('too-many-cells', `That file has more than ${SCIENCE_MAX_CELLS} cells, the most a notebook can hold`);
  return { ok: true, notebook: { title: cleanTitle(title) || 'Imported notebook', discipline, cells } };
}

/** Fence languages whose block is a calculation: what our own export writes, and a block with no language at all. */
const COMPUTE_LANGUAGES = new Set(['', 'compute', 'mathjs']);
/** The language our markdown export gives a compute cell's answer. */
export const RESULT_LANGUAGE = 'result';

/** The text of a `# Heading` line without its markdown escapes, or null when it is not one. */
function headingText(line: string): string | null {
  if (!/^# /.test(line)) return null;
  const text = line.slice(2, 1000).trim().replace(/\\([!-/:-@[-`{-~])/g, '$1');
  return text === '' ? null : text;
}

/** `---`, `***` or `___`, alone on a line. */
function isRule(line: string): boolean {
  if (/^ {4}/.test(line)) return false;
  const marks = line.replace(/\s/g, '');
  return marks.length >= 3 && (/^-+$/.test(marks) || /^\*+$/.test(marks) || /^_+$/.test(marks));
}

/**
 * Markdown into cells: a horizontal rule starts a new text cell, and a fenced block with no language (or `compute`)
 * becomes a compute cell. A block in any other language is somebody's code sample and stays in the text. A first
 * line `# Title` names the notebook.
 */
export function importMarkdown(text: string, fallbackTitle: string): ImportResult {
  if (tooLarge(text)) return TOO_LARGE;
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  let title = fallbackTitle;
  const first = lines.findIndex((l) => l.trim() !== '');
  const heading = first < 0 ? null : headingText(lines[first]!);
  if (heading !== null) {
    title = heading;
    lines.splice(0, first + 1);
  }

  const cells: ScienceCell[] = [];
  let buffer: string[] = [];
  const flush = () => {
    cells.push(...markdownCells(buffer.join('\n').replace(/^\n+/, '').trimEnd()));
    buffer = [];
  };
  // True right after a compute block, across blank lines: where our own export puts that block's answer.
  let afterCompute = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (line.trim() === '') {
      buffer.push(line);
      continue;
    }
    const resultHere = afterCompute;
    afterCompute = false;
    const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (opening !== null && !(opening[1]![0] === '`' && opening[2]!.includes('`'))) {
      const fence = opening[1]!;
      let end = i + 1;
      while (end < lines.length) {
        const close = lines[end]!.trim();
        if (close.length >= fence.length && close[0] === fence[0] && close === fence[0]!.repeat(close.length)) break;
        end += 1;
      }
      const body = lines.slice(i + 1, end).join('\n');
      const language = opening[2]!.trim().split(/\s+/)[0]!.toLowerCase();
      // An unclosed fence runs to the end of the file, as every markdown reader has it: keep it as written.
      if (end < lines.length && language === RESULT_LANGUAGE && resultHere) {
        // A stale answer: the notebook works it out again.
      } else if (end < lines.length && COMPUTE_LANGUAGES.has(language) && body.trim() !== '' && body.length <= MAX_COMPUTE) {
        flush();
        cells.push({ kind: 'compute', id: newCellId(), source: body });
        afterCompute = true;
      } else {
        // One at a time: spread as arguments, a very long block would overflow the stack.
        for (const kept of lines.slice(i, end + 1)) buffer.push(kept);
      }
      i = end;
      continue;
    }
    // Dashes right under a line of text underline a heading; they do not separate anything.
    if (isRule(line) && !(line.includes('-') && i > 0 && lines[i - 1]!.trim() !== '' && buffer.length > 0)) {
      flush();
      continue;
    }
    buffer.push(withoutEmbeddedImages(line));
  }
  flush();
  return finish(title, 'general', cells);
}

const Lines = z.union([z.string(), z.array(z.string())]).transform((v) => (typeof v === 'string' ? v : v.join('')));
const Output = z
  .object({
    output_type: z.string(),
    text: Lines.optional().catch(undefined),
    data: z.object({ 'text/plain': Lines.optional().catch(undefined) }).optional().catch(undefined),
    ename: z.string().optional().catch(undefined),
    evalue: z.string().optional().catch(undefined),
  });
const Notebook = z.object({
  nbformat: z.number(),
  metadata: z
    .object({
      title: z.string().optional().catch(undefined),
      kernelspec: z.object({ language: z.string().optional().catch(undefined) }).optional().catch(undefined),
      language_info: z.object({ name: z.string().optional().catch(undefined) }).optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
  cells: z.array(z.object({ cell_type: z.string(), source: Lines, outputs: z.array(z.unknown()).optional().catch(undefined) })),
});

/** Terminal colour and cursor codes, which Jupyter keeps in tracebacks. */
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

/** One code cell's text outputs, as one string. Images and widgets are left out. */
function outputText(outputs: readonly unknown[]): string {
  const parts: string[] = [];
  for (const raw of outputs) {
    const parsed = Output.safeParse(raw);
    if (!parsed.success) continue;
    const o = parsed.data;
    if (o.output_type === 'stream' && o.text) parts.push(o.text);
    else if ((o.output_type === 'execute_result' || o.output_type === 'display_data') && o.data?.['text/plain']) parts.push(o.data['text/plain']);
    else if (o.output_type === 'error') parts.push([o.ename, o.evalue].filter(Boolean).join(': '));
  }
  const text = parts.map((p) => p.replace(/\n$/, '')).join('\n').replace(ANSI, '').trimEnd();
  return text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}\n… (${text.length - MAX_OUTPUT} more characters)` : text;
}

const quote = (text: string): string =>
  text
    .split('\n')
    .map((l) => (l === '' ? '>' : `> ${l}`))
    .join('\n');

/**
 * A Jupyter notebook (nbformat 4) into text cells. Markdown cells carry over; a code cell becomes a fenced block in
 * its own language with its text output quoted below. The code is shown, never run.
 */
export function importIpynb(jsonText: string, fallbackTitle = 'Imported notebook'): ImportResult {
  if (tooLarge(jsonText)) return TOO_LARGE;
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText.replace(/^\uFEFF/, ''));
  } catch {
    return fail('malformed', 'That file is not valid JSON');
  }
  const version = z.object({ nbformat: z.number() }).safeParse(raw);
  if (!version.success) return fail('malformed', 'That file is not a Jupyter notebook');
  if (version.data.nbformat !== 4) return fail('unsupported', `Jupyter format ${version.data.nbformat} is not supported; save it as version 4 first`);
  const parsed = Notebook.safeParse(raw);
  if (!parsed.success) return fail('malformed', 'That Jupyter notebook is damaged');
  const nb = parsed.data;

  const language = (nb.metadata?.language_info?.name ?? nb.metadata?.kernelspec?.language ?? '').toLowerCase().replace(/[^a-z0-9+#.-]/g, '').slice(0, 20);
  let title = nb.metadata?.title ?? '';
  const cells: ScienceCell[] = [];
  for (const cell of nb.cells) {
    if (cell.cell_type === 'markdown') {
      if (title.trim() === '') title = cell.source.split('\n').map(headingText).find((t) => t !== null) ?? '';
      cells.push(...markdownCells(withoutEmbeddedImages(cell.source)));
    } else if (cell.source.trim() !== '' || (cell.outputs?.length ?? 0) > 0) {
      // `raw` cells and any type a later minor version adds are text too.
      const code = cell.cell_type === 'code';
      const parts = cell.source.trim() === '' ? [] : [fenced(cell.source, code ? language || 'code' : 'text')];
      const output = code ? outputText(cell.outputs ?? []) : '';
      if (output !== '') parts.push(`> Output:\n>\n${quote(fenced(output, 'text'))}`);
      cells.push(...markdownCells(parts.join('\n\n')));
    }
  }
  return finish(title.trim() === '' ? fallbackTitle : title, 'general', cells);
}

/** Our own JSON export, or a bare notebook file. */
export function importJson(jsonText: string): ImportResult {
  if (tooLarge(jsonText)) return TOO_LARGE;
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText.replace(/^\uFEFF/, ''));
  } catch {
    return fail('malformed', 'That file is not valid JSON');
  }
  if (typeof raw === 'object' && raw !== null && 'nbformat' in raw) return importIpynb(jsonText);
  const inner = typeof raw === 'object' && raw !== null && 'notebook' in raw ? raw.notebook : raw;
  const notebook = migrateScienceNotebook(inner);
  if (notebook === null) return fail('unsupported', 'That file is not a Midnite Science notebook this version can read');
  // Unlike text, an empty notebook of ours is a real one.
  return { ok: true, notebook: { title: notebook.title, discipline: notebook.discipline, cells: freshCellIds(notebook.cells) } };
}

/** Parses a picked file by its format; `name` titles a file that does not name itself. */
export function importNotebookText(file: { name: string; format: ScienceImportFormat; text: string }): ImportResult {
  const stem = file.name.replace(/\.[^.]+$/, '');
  switch (file.format) {
    case 'md':
      return importMarkdown(file.text, stem);
    case 'ipynb':
      return importIpynb(file.text, stem);
    case 'json':
      return importJson(file.text);
  }
}
