// @vitest-environment node
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AGENT_ROWS_MAX, AGENT_TEXT_MAX, SCIENCE_AGENT_TOOLS, scienceListNotebooks, scienceReadNotebook } from './agent-tools';
import { createNotebookStore, type NotebookStore } from './notebook-store';

let dir: string;
let store: NotebookStore;
const trash = vi.fn();
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sci-agent-'));
  store = createNotebookStore(dir, trash);
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const snapshot = async () =>
  Promise.all((await readdir(dir)).sort().map(async (f) => [f, await readFile(join(dir, f), 'utf8')] as const));

async function make() {
  const res = await store.create({
    title: 'Lab',
    discipline: 'physics',
    cells: [
      { kind: 'markdown', id: 'c-aaaaaaaa', source: 'x'.repeat(AGENT_TEXT_MAX + 5) },
      { kind: 'table', id: 'c-bbbbbbbb', name: 'T', columns: ['a'], rows: Array.from({ length: AGENT_ROWS_MAX + 3 }, (_, i) => [i]) },
      { kind: 'compute', id: 'c-cccccccc', source: '1 + 1' },
    ],
  });
  if (!res.ok) throw new Error('create failed');
  return res.value.notebook.id;
}

describe('science agent tools', () => {
  it('declares both tools read-only', () => {
    expect(SCIENCE_AGENT_TOOLS.map((t) => [t.name, t.annotations.readOnlyHint])).toEqual([
      ['science_list_notebooks', true],
      ['science_read_notebook', true],
    ]);
  });

  it('lists and reads without changing a byte on disk, not even an unreadable file', async () => {
    const id = await make();
    await writeFile(join(dir, 'nb-zzzzzzzzzzzz.json'), '{broken');
    const before = await snapshot();

    expect(await scienceListNotebooks.run(store, {})).toMatchObject({ ok: true, value: { notebooks: [{ id, title: 'Lab', cellCount: 3 }], unreadable: 1 } });
    expect(await scienceReadNotebook.run(store, { id })).toMatchObject({ ok: true });
    expect(await snapshot()).toEqual(before);
    expect(trash).not.toHaveBeenCalled();
  });

  it('shortens long cells and says how much was left out', async () => {
    const res = await scienceReadNotebook.run(store, { id: await make() });
    if (!res.ok) throw new Error('read failed');
    const [text, table, compute] = res.value.notebook.cells;
    expect(text).toMatchObject({ omitted: '5 more characters' });
    expect(table).toMatchObject({ omitted: '3 more rows' });
    expect(table!.kind === 'table' && table!.rows).toHaveLength(AGENT_ROWS_MAX);
    expect(compute).toEqual({ kind: 'compute', id: 'c-cccccccc', source: '1 + 1' });
  });

  it('answers bad input and an unknown id with an error, never a throw', async () => {
    for (const input of [undefined, {}, { id: '../../etc/passwd' }, { id: 'nb-aaaaaaaaaaaa', extra: 1 }]) {
      expect(await scienceReadNotebook.run(store, input)).toMatchObject({ ok: false, kind: 'error' });
    }
    expect(await scienceReadNotebook.run(store, { id: 'nb-aaaaaaaaaaaa' })).toMatchObject({ ok: false, message: 'Notebook not found' });
  });
});
