// @vitest-environment node
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PromptTemplateSchema, type PromptTemplate } from '@midnite/studio-shared';

import { createPromptStore, PROMPT_FILE_MAX_BYTES, type PromptStore } from './prompt-store';

const template = (id: string, extra: Partial<PromptTemplate> = {}): PromptTemplate =>
  PromptTemplateSchema.parse({ id, title: `Template ${id}`, userTemplate: 'Review {{diff}}', ...extra });

let base: string;
let repo: string;
let userDir: string;
let outside: string;
let clock: Date;
let store: PromptStore;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'prompts-store-'));
  repo = join(base, 'repo');
  userDir = join(base, 'user-data', 'prompts');
  outside = join(base, 'outside');
  await mkdir(repo, { recursive: true });
  await mkdir(outside, { recursive: true });
  clock = new Date('2026-12-02T10:00:00.000Z');
  store = createPromptStore({
    userDir,
    workdir: async (repoId) => (repoId === 'r1' ? repo : null),
    now: () => clock,
  });
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

describe('prompt store — reading', () => {
  it('lists nothing, and creates nothing, when neither directory exists', async () => {
    expect(await store.list('r1')).toEqual({ templates: [], problems: [] });
    expect(existsSync(join(repo, '.midnite'))).toBe(false);
    expect(existsSync(userDir)).toBe(false);
  });

  it('lists the user library alone without a repo, or for an unknown repo', async () => {
    await store.save('user', undefined, template('mine'));
    await store.save('repo', 'r1', template('shared'));
    expect((await store.list()).templates.map((e) => [e.scope, e.template.id])).toEqual([['user', 'mine']]);
    expect((await store.list('nope')).templates.map((e) => e.template.id)).toEqual(['mine']);
    expect((await store.list('r1')).templates.map((e) => [e.scope, e.template.id])).toEqual([
      ['repo', 'shared'],
      ['user', 'mine'],
    ]);
  });

  it('reports an unreadable file beside the readable ones', async () => {
    await store.save('repo', 'r1', template('good'));
    const dir = join(repo, '.midnite', 'prompts');
    await writeFile(join(dir, 'broken.json'), '{ not json');
    await writeFile(join(dir, 'invalid.json'), JSON.stringify({ id: 'invalid' }));
    await writeFile(join(dir, 'renamed.json'), JSON.stringify(template('other')));
    await writeFile(join(dir, 'huge.json'), 'x'.repeat(PROMPT_FILE_MAX_BYTES + 1));
    await writeFile(join(dir, 'notes.txt'), 'ignored');
    const { templates, problems } = await store.list('r1');
    expect(templates.map((e) => e.template.id)).toEqual(['good']);
    expect(problems.map((p) => p.file).sort()).toEqual(['broken.json', 'huge.json', 'invalid.json', 'renamed.json']);
    expect(problems.find((p) => p.file === 'renamed.json')?.message).toMatch(/does not match its id/);
  });

  it('refuses a symlinked template file and a prompts directory that leaves the repo', async () => {
    await writeFile(join(outside, 'leak.json'), JSON.stringify(template('leak')));
    await mkdir(join(repo, '.midnite', 'prompts'), { recursive: true });
    await symlink(join(outside, 'leak.json'), join(repo, '.midnite', 'prompts', 'leak.json'));
    expect((await store.list('r1')).problems).toEqual([{ scope: 'repo', file: 'leak.json', message: 'not a regular file' }]);

    await rm(join(repo, '.midnite'), { recursive: true });
    await mkdir(join(outside, 'prompts'), { recursive: true });
    await writeFile(join(outside, 'prompts', 'leak.json'), JSON.stringify(template('leak')));
    await symlink(outside, join(repo, '.midnite'));
    expect(await store.list('r1')).toEqual({ templates: [], problems: [] });
  });
});

describe('prompt store — writing', () => {
  it('refuses to write a template the next load would drop for its size', async () => {
    const big = { ...template('big'), systemPrompt: '語'.repeat(190_000), userTemplate: '語'.repeat(190_000) };
    const result = await store.save('user', undefined, big);
    expect(result).toMatchObject({ ok: false });
    expect((await store.list(undefined)).templates.map((e) => e.template.id)).not.toContain('big');
  });

  it('creates .midnite/prompts on the first save and writes pretty JSON named by id', async () => {
    const result = await store.save('repo', 'r1', template('review-diff'));
    expect(result).toMatchObject({ ok: true, value: { scope: 'repo', file: 'review-diff.json' } });
    const raw = await readFile(join(repo, '.midnite', 'prompts', 'review-diff.json'), 'utf8');
    expect(raw.endsWith('}\n')).toBe(true);
    expect(JSON.parse(raw)).toMatchObject({ id: 'review-diff', createdAt: clock.toISOString(), updatedAt: clock.toISOString() });
  });

  it('keeps createdAt across saves and moves updatedAt', async () => {
    await store.save('user', undefined, template('t'));
    const first = clock.toISOString();
    clock = new Date('2026-12-03T09:00:00.000Z');
    const second = await store.save('user', undefined, template('t', { title: 'Renamed', createdAt: '2020-01-01T00:00:00.000Z' }));
    expect(second).toMatchObject({ ok: true, value: { template: { title: 'Renamed', createdAt: first, updatedAt: clock.toISOString() } } });
  });

  it("takes a caller's createdAt on the first save (an import keeps its history)", async () => {
    const result = await store.save('user', undefined, template('imported', { createdAt: '2020-01-01T00:00:00.000Z' }));
    expect(result).toMatchObject({ ok: true, value: { template: { createdAt: '2020-01-01T00:00:00.000Z' } } });
  });

  it('writes the user library privately (0600)', async () => {
    await store.save('user', undefined, template('private'));
    expect((await stat(join(userDir, 'private.json'))).mode & 0o777).toBe(0o600);
  });

  it('answers an error envelope for an unknown repo or a missing repoId, never throwing', async () => {
    expect(await store.save('repo', 'nope', template('x'))).toEqual({ ok: false, kind: 'error', message: 'Unknown repository: nope' });
    expect(await store.save('repo', undefined, template('x'))).toMatchObject({ ok: false, kind: 'error' });
  });

  it('refuses to write through a .midnite symlinked out of the repository', async () => {
    await symlink(outside, join(repo, '.midnite'));
    expect(await store.save('repo', 'r1', template('x'))).toMatchObject({ ok: false, kind: 'error' });
    expect(existsSync(join(outside, 'prompts'))).toBe(false);
  });

  it('refuses to overwrite a symlinked template file', async () => {
    await mkdir(join(repo, '.midnite', 'prompts'), { recursive: true });
    await writeFile(join(outside, 'target.json'), 'keep');
    await symlink(join(outside, 'target.json'), join(repo, '.midnite', 'prompts', 'x.json'));
    expect(await store.save('repo', 'r1', template('x'))).toMatchObject({ ok: false, message: expect.stringMatching(/symlink/) });
    expect(await readFile(join(outside, 'target.json'), 'utf8')).toBe('keep');
  });

  it('serialises concurrent saves to one directory', async () => {
    const results = await Promise.all(['a', 'b', 'c', 'd'].map((id) => store.save('repo', 'r1', template(id))));
    expect(results.every((r) => r.ok)).toBe(true);
    expect((await store.list('r1')).templates.map((e) => e.template.id)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('prompt store — ids', () => {
  it('refuses an id that is not a slug even when called directly, past the IPC schema', async () => {
    expect(await store.save('user', undefined, { ...template('ok'), id: '../escape' })).toMatchObject({ ok: false, kind: 'error' });
    expect(await store.delete('user', undefined, '../escape')).toMatchObject({ ok: false, kind: 'error' });
    expect(existsSync(join(base, 'user-data', 'escape.json'))).toBe(false);
  });
});

describe('prompt store — deleting', () => {
  it('removes a template from its scope only', async () => {
    await store.save('repo', 'r1', template('same'));
    await store.save('user', undefined, template('same'));
    expect(await store.delete('repo', 'r1', 'same')).toEqual({ ok: true });
    expect((await store.list('r1')).templates.map((e) => e.scope)).toEqual(['user']);
  });

  it('answers an error for a template that is not there', async () => {
    expect(await store.delete('user', undefined, 'ghost')).toEqual({ ok: false, kind: 'error', message: 'No prompt template "ghost"' });
    expect(await store.delete('repo', 'r1', 'ghost')).toMatchObject({ ok: false, kind: 'error' });
  });

  it('removes a symlinked template file itself, never what it points at', async () => {
    await mkdir(join(repo, '.midnite', 'prompts'), { recursive: true });
    await writeFile(join(outside, 'target.json'), 'keep');
    await symlink(join(outside, 'target.json'), join(repo, '.midnite', 'prompts', 'x.json'));
    expect(await store.delete('repo', 'r1', 'x')).toEqual({ ok: true });
    expect(await readFile(join(outside, 'target.json'), 'utf8')).toBe('keep');
  });
});
