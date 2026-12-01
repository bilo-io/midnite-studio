import type { ActJob, ActSkipReason, ActWorkflow } from '@midnite/studio-shared';

import { expandMatrix, matrixLabel, parseMatrix, substituteMatrix } from './matrix';

/**
 * A deliberately small reader for the part of a GitHub Actions workflow the "Run here" list needs: the
 * workflow `name:` and, under `jobs:`, each job's id, `name:`, `runs-on:` and `needs:`. It is not a YAML
 * parser (the repo carries none, and the rest of a workflow is act's business, not ours): it walks
 * indentation, and anything it does not recognise leaves a field at its default rather than throwing.
 * A workflow with no readable `jobs:` yields an empty job list.
 */

const stripComment = (line: string): string => {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i]!;
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]!))) return line.slice(0, i);
  }
  return line;
};

const unquote = (v: string): string => {
  const t = v.trim();
  return t.length >= 2 && (t[0] === '"' || t[0] === "'") && t[t.length - 1] === t[0] ? t.slice(1, -1) : t;
};

const flowList = (v: string): string[] =>
  v
    .slice(1, -1)
    .split(',')
    .map(unquote)
    .filter(Boolean);

const indentOf = (line: string): number => line.length - line.trimStart().length;

/** Why `act` cannot run a job whose `runs-on` is these labels in a Linux container, or `undefined` if it can. */
export function skipReasonFor(runsOn: readonly string[]): ActSkipReason | undefined {
  const labels = runsOn.map((l) => l.toLowerCase());
  if (labels.some((l) => l.startsWith('macos'))) return 'macos';
  if (labels.some((l) => l.startsWith('windows'))) return 'windows';
  if (labels.includes('self-hosted')) return 'self-hosted';
  return undefined;
}

export function parseWorkflow(file: string, text: string): ActWorkflow {
  const lines = text.split(/\r?\n/).map(stripComment).filter((l) => l.trim() !== '');
  let name = '';
  let jobsAt = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i]!;
    if (indentOf(l) !== 0) continue;
    const m = /^name:\s*(.*)$/.exec(l);
    if (m && !name) name = unquote(m[1]!);
    if (/^jobs:\s*$/.test(l)) jobsAt = i;
  }
  const fallback = file.split('/').pop() ?? file;
  if (jobsAt < 0) return { file, name: name || fallback, jobs: [] };

  const jobs: ActJob[] = [];
  let jobIndent = -1;
  let cur: { id: string; name: string; runsOn: string[]; needs: string[]; body: string[] } | null = null;
  const flush = (): void => {
    if (!cur) return;
    const base = { id: cur.id, name: cur.name || cur.id, needs: cur.needs };
    const spec = parseMatrix(cur.body);
    const cells = spec ? expandMatrix(spec) : [];
    if (cells.length === 0) {
      const skip = skipReasonFor(cur.runsOn);
      jobs.push({ ...base, runsOn: cur.runsOn, ...(skip ? { skip } : {}) });
    }
    // One entry per combination: `runs-on: ${{ matrix.os }}` resolves per cell, so a macOS cell is skipped alone.
    for (const cell of cells) {
      const runsOn = cur.runsOn.map((l) => substituteMatrix(l, cell));
      const skip = skipReasonFor(runsOn);
      jobs.push({
        ...base,
        name: `${substituteMatrix(base.name, cell)} (${matrixLabel(cell)})`,
        runsOn,
        matrix: cell,
        ...(skip ? { skip } : {}),
      });
    }
    cur = null;
  };
  // Which list-valued key a following `- item` line belongs to.
  let listKey: 'runs-on' | 'needs' | null = null;
  let mappingRunsOn = false;

  for (let i = jobsAt + 1; i < lines.length; i += 1) {
    const l = lines[i]!;
    const ind = indentOf(l);
    if (ind === 0) break; // the next top-level key ends `jobs:`
    if (jobIndent < 0) jobIndent = ind;
    const body = l.trim();
    if (ind === jobIndent) {
      flush();
      const m = /^([^\s:#][^:]*):\s*$/.exec(body);
      if (m) cur = { id: unquote(m[1]!), name: '', runsOn: [], needs: [], body: [] };
      listKey = null;
      mappingRunsOn = false;
      continue;
    }
    if (!cur) continue;
    cur.body.push(l);
    const keyIndent = indentOfFirstChild(lines, i, jobIndent);
    if (ind === keyIndent) {
      listKey = null;
      mappingRunsOn = false;
      const m = /^([\w-]+):\s*(.*)$/.exec(body);
      if (!m) continue;
      const [, key, raw] = m as unknown as [string, string, string];
      const val = raw.trim();
      if (key === 'name' && val) cur.name = unquote(val);
      else if (key === 'runs-on' || key === 'needs') {
        const target = key === 'runs-on' ? cur.runsOn : cur.needs;
        if (!val) {
          listKey = key;
          mappingRunsOn = key === 'runs-on';
        } else if (val.startsWith('[') && val.endsWith(']')) target.push(...flowList(val));
        else target.push(unquote(val));
      }
    } else if (ind > keyIndent && listKey) {
      const item = /^-\s*(.*)$/.exec(body);
      if (item) {
        (listKey === 'runs-on' ? cur.runsOn : cur.needs).push(unquote(item[1]!));
        mappingRunsOn = false;
      } else if (mappingRunsOn) {
        // `runs-on: { group: …, labels: … }` — a runner group is a self-hosted fleet, which act has none of.
        if (!cur.runsOn.includes('self-hosted')) cur.runsOn.push('self-hosted');
      }
    }
  }
  flush();
  return { file, name: name || fallback, jobs };
}

/** The indent of a job's own keys: the first line under the job header that is deeper than the header. */
function indentOfFirstChild(lines: readonly string[], at: number, jobIndent: number): number {
  let i = at;
  while (i > 0 && indentOf(lines[i]!) !== jobIndent) i -= 1; // back to the job header
  const next = lines[i + 1];
  return next === undefined ? jobIndent : indentOf(next);
}
