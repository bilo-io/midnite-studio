import { describe, expect, it, vi } from 'vitest';

import { resolveContextTokens } from './context-collector';
import { fakePorts, status } from './fakes';

describe('resolveContextTokens', () => {
  it('returns text with no tokens untouched, minus escape backslashes', async () => {
    const r = await resolveContextTokens('plain {{name}} \\{{repo.tree}}', fakePorts());
    expect(r.text).toBe('plain {{name}} {{repo.tree}}');
    expect(r.resolved).toEqual([]);
  });

  it('resolves the repo tree', async () => {
    const r = await resolveContextTokens('Files:\n{{repo.tree}}', fakePorts());
    expect(r.text).toBe('Files:\nsrc/\n  a.ts\n  b.ts\nREADME.md');
  });

  it('resolves staged, unstaged and combined diffs, skipping untracked files', async () => {
    const staged = await resolveContextTokens('{{repo.diff:staged}}', fakePorts());
    expect(staged.text).toContain('diff --git a/src/a.ts b/src/a.ts');
    expect(staged.text).toContain('+staged line');
    expect(staged.text).not.toContain('src/b.ts');
    const all = await resolveContextTokens('{{repo.diff}}', fakePorts());
    expect(all.text).toContain('+staged line');
    expect(all.text).toContain('+unstaged line');
    expect(all.text).not.toContain('notes.txt');
  });

  it('says when there are no changes', async () => {
    const ports = fakePorts({ status: async () => ({ ok: true, value: { ...status, entries: [] } }) });
    expect((await resolveContextTokens('{{repo.diff}}', ports)).text).toBe('(no changes)');
  });

  it('lists files past maxDiffFiles by name instead of reading them', async () => {
    const fileDiff = vi.fn(fakePorts().fileDiff);
    const r = await resolveContextTokens('{{repo.diff}}', fakePorts({ fileDiff }), { maxDiffFiles: 1 });
    expect(fileDiff).toHaveBeenCalledTimes(1);
    expect(r.text).toContain('1 more changed file(s) not shown: src/b.ts');
  });

  it('resolves status and history', async () => {
    const r = await resolveContextTokens('{{repo.status}}\n--\n{{repo.log:2}}', fakePorts());
    expect(r.text).toContain('branch: feature/x');
    expect(r.text).toContain('M. src/a.ts');
    expect(r.text).toContain('.M src/b.ts');
    expect(r.text).toContain('.? notes.txt');
    expect(r.text).toContain('Ann: commit 1');
    expect(r.text).not.toContain('commit 2');
  });

  it('reads files, and refuses a path outside the repository without calling the port', async () => {
    const readFile = vi.fn(fakePorts().readFile);
    const r = await resolveContextTokens('{{file:src/a.ts}} {{file:../secret}}', fakePorts({ readFile }));
    expect(r.text).toContain('contents of src/a.ts');
    expect(r.text).toContain('is not a repo-relative path');
    expect(readFile).toHaveBeenCalledTimes(1);
    expect(r.problems).toHaveLength(1);
  });

  it('resolves a graph node with its neighbours and source', async () => {
    const r = await resolveContextTokens('{{graph:router}}', fakePorts());
    expect(r.text).toContain('Router (code; community: routing)');
    expect(r.text).toContain('source: src/router.ts:L10');
    expect(r.text).toContain('calls Handler');
    expect(r.text).toContain('imports Server');
  });

  it('reports an unknown node, a missing graph and a thrown port without throwing', async () => {
    expect((await resolveContextTokens('{{graph:Nope}}', fakePorts())).problems[0]).toMatch(/no graph node matches/);
    expect((await resolveContextTokens('{{graph:x}}', fakePorts({ graph: async () => ({ ok: false, message: 'no graph' }) }))).text).toBe('[graph:x: no graph]');
    const r = await resolveContextTokens('{{repo.tree}}', fakePorts({ listFiles: async () => { throw new Error('boom'); } }));
    expect(r.text).toBe('[repo.tree: boom]');
    expect(r.resolved[0]?.error).toBe('boom');
  });

  it('rejects a bad diff scope and a bad log count', async () => {
    expect((await resolveContextTokens('{{repo.diff:head}}', fakePorts())).problems[0]).toMatch(/unknown diff scope/);
    expect((await resolveContextTokens('{{repo.log:abc}}', fakePorts())).problems[0]).toMatch(/not a commit count/);
  });

  it('fetches a repeated token once and substitutes it everywhere', async () => {
    const listFiles = vi.fn(fakePorts().listFiles);
    const r = await resolveContextTokens('{{repo.tree}}|{{repo.tree}}', fakePorts({ listFiles }));
    expect(listFiles).toHaveBeenCalledTimes(1);
    expect(r.text.split('|')[0]).toBe(r.text.split('|')[1]);
  });

  it('fits the injected context to the budget and flags what was cut', async () => {
    const big = Array.from({ length: 2000 }, (_, i) => `row ${i}`).join('\n');
    const r = await resolveContextTokens('{{file:big.txt}} and {{file:small.txt}}', fakePorts({ readFile: async (p) => ({ ok: true, value: p === 'big.txt' ? big : 'tiny' }) }), { budgetTokens: 200, strategy: 'head' });
    expect(r.resolved[0]).toMatchObject({ truncated: true });
    expect(r.resolved[1]).toMatchObject({ truncated: false, text: 'tiny' });
    expect(r.injectedTokens).toBeLessThanOrEqual(200);
    expect(r.text.endsWith('tiny')).toBe(true);
  });

  it('does not re-scan resolved text for tokens', async () => {
    const r = await resolveContextTokens('{{file:a.md}}', fakePorts({ readFile: async () => ({ ok: true, value: '{{repo.tree}}' }) }));
    expect(r.text).toBe('{{repo.tree}}');
  });
});
