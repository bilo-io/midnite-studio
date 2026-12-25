// @vitest-environment node
import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createRecordingContext } from '@midnite/studio-runtime';
import { CHANNELS, SCIENCE_NOTEBOOK_IMPORT_MAX_BYTES } from '@midnite/studio-shared';

import { scienceModuleMain } from './module';
import { exportFileName, exportNotebook, importNotebook } from './notebook-files';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sci-files-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const save = (filePath: string | undefined) => async () => ({ canceled: filePath === undefined, ...(filePath ? { filePath } : {}) });
const pick = (path: string | null) => async () => (path === null ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [path] });

describe('exportFileName', () => {
  it.each([
    ['Pendulum lab', 'Pendulum lab.md'],
    ['../../etc/passwd', 'etc passwd.md'],
    ['a/b\\c:d\u0000e', 'a b c d e.md'],
    ['.hidden', 'hidden.md'],
    ['', 'notebook.md'],
    ['///', 'notebook.md'],
  ])('turns %j into %j', (title, name) => {
    expect(exportFileName(title, 'md')).toBe(name);
  });
});

describe('exportNotebook', () => {
  const req = { format: 'html' as const, content: '<!doctype html>é', suggestedName: 'Lab' };

  it('writes where the dialog says and answers with the name only', async () => {
    const path = join(dir, 'Lab.html');
    expect(await exportNotebook(save(path), req)).toEqual({ ok: true, value: { name: 'Lab.html' } });
    expect(await readFile(path, 'utf8')).toBe(req.content);
    expect(await readdir(dir)).toEqual(['Lab.html']);
  });

  it("leaves the chosen folder's permissions alone", async () => {
    await chmod(dir, 0o755);
    await exportNotebook(save(join(dir, 'Lab.html')), req);
    expect((await stat(dir)).mode & 0o777).toBe(0o755);
  });

  it('answers cancelled, a missing dialog and a failed write without throwing', async () => {
    expect(await exportNotebook(save(undefined), req)).toEqual({ ok: true, value: { cancelled: true } });
    expect(await exportNotebook(undefined, req)).toMatchObject({ ok: false, kind: 'error' });
    expect(await exportNotebook(save(join(dir, 'missing', 'x.html')), req)).toMatchObject({ ok: false, kind: 'error' });
  });
});

describe('importNotebook', () => {
  it('answers with the name, format and text', async () => {
    const path = join(dir, 'Lab.IPYNB');
    await writeFile(path, '{}');
    expect(await importNotebook(pick(path))).toEqual({ ok: true, value: { name: 'Lab.IPYNB', format: 'ipynb', text: '{}' } });
    expect(await importNotebook(pick(null))).toEqual({ ok: true, value: { cancelled: true } });
  });

  it('takes a file of exactly 10 MB and refuses one a byte larger', async () => {
    const path = join(dir, 'big.md');
    await writeFile(path, Buffer.alloc(SCIENCE_NOTEBOOK_IMPORT_MAX_BYTES, 'a'));
    expect(await importNotebook(pick(path))).toMatchObject({ ok: true });
    await writeFile(path, Buffer.alloc(SCIENCE_NOTEBOOK_IMPORT_MAX_BYTES + 1, 'a'));
    expect(await importNotebook(pick(path))).toEqual({ ok: false, kind: 'error', message: 'Larger than 10 MB' });
  });

  it('refuses another file type, whatever the dialog let through', async () => {
    const path = join(dir, 'run.py');
    await writeFile(path, 'print(1)');
    expect(await importNotebook(pick(path))).toMatchObject({ ok: false, message: 'Unsupported file type' });
  });
});

describe('over the channel', () => {
  it('exports and imports through the one op union, and refuses an unknown format', async () => {
    const path = join(dir, 'x.md');
    const ctx = createRecordingContext();
    scienceModuleMain.register(ctx, { userData: dir, showSaveDialog: save(path), showOpenDialog: pick(path) });
    const req = { op: 'exportNotebook', format: 'md', content: '# x', suggestedName: 'x' };
    expect(await ctx.invoke(CHANNELS.science, req)).toEqual({ ok: true, value: { name: 'x.md' } });
    expect(await ctx.invoke(CHANNELS.science, { op: 'importNotebook' })).toMatchObject({ ok: true, value: { text: '# x' } });
    expect(await ctx.invoke(CHANNELS.science, { ...req, format: 'exe' })).toMatchObject({ ok: false, kind: 'error' });
  });
});
