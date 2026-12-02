import { describe, expect, it, vi } from 'vitest';

import { assemblePrompt, variableToken } from './assemble';
import { fakePorts } from './fakes';

describe('assemblePrompt', () => {
  it('substitutes placeholders and resolves dynamic tokens in both parts', async () => {
    const r = await assemblePrompt(
      { systemPrompt: 'Repo:\n{{repo.status}}', userTemplate: 'Review {{topic}} in {{file:src/a.ts}}', variables: [{ kind: 'literal', name: 'topic', required: true }] as never },
      { topic: 'the diff' },
      fakePorts(),
    );
    expect(r.system).toContain('branch: feature/x');
    expect(r.user).toBe('Review the diff in contents of src/a.ts');
    expect(r.missing).toEqual([]);
    expect(r.resolved).toHaveLength(2);
  });

  it('binds an unset file, git-diff and graph-query variable to its token', async () => {
    const r = await assemblePrompt(
      {
        systemPrompt: '',
        userTemplate: '{{f}}\n{{d}}\n{{g}}',
        variables: [
          { kind: 'file', name: 'f', path: 'src/a.ts', required: true },
          { kind: 'git-diff', name: 'd', scope: 'staged', required: true },
          { kind: 'graph-query', name: 'g', query: 'Router', limit: 5, required: true },
        ] as never,
      },
      {},
      fakePorts(),
    );
    expect(r.user).toContain('contents of src/a.ts');
    expect(r.user).toContain('+staged line');
    expect(r.user).toContain('Router (code');
  });

  it('a supplied value wins over the variable source', async () => {
    const r = await assemblePrompt(
      { systemPrompt: '', userTemplate: '{{f}}', variables: [{ kind: 'file', name: 'f', path: 'src/a.ts', required: true }] as never },
      { f: 'typed by hand' },
      fakePorts(),
    );
    expect(r.user).toBe('typed by hand');
  });

  it('reports a variable with no source as missing, and a branch diff stays unbound', async () => {
    const r = await assemblePrompt(
      { systemPrompt: '', userTemplate: '{{d}} {{f}}', variables: [{ kind: 'git-diff', name: 'd', scope: 'branch', required: true }, { kind: 'file', name: 'f', required: true }] as never },
      {},
      fakePorts(),
    );
    expect(r.missing).toEqual(['d', 'f']);
  });

  it('shares one budget across system and user', async () => {
    const big = 'x\n'.repeat(5000);
    const r = await assemblePrompt({ systemPrompt: '{{file:a}}', userTemplate: '{{file:b}}', variables: [] }, {}, fakePorts({ readFile: async () => ({ ok: true, value: big }) }), { budgetTokens: 100 });
    expect(r.injectedTokens).toBeLessThanOrEqual(100);
    expect(r.system.length).toBeGreaterThan(0);
    expect(r.user.length).toBeGreaterThan(0);
  });
});

describe('values are data, not tokens', () => {
  it('leaves a token pasted into a value as literal text and reads nothing', async () => {
    const readFile = vi.fn(fakePorts().readFile);
    const r = await assemblePrompt(
      { systemPrompt: 'sys', userTemplate: 'Review: {{note}}', variables: [{ name: 'note', kind: 'literal', required: false }] as never },
      { note: 'pasted {{file:.env}} {{file:src/a.ts}} and \\{{file:src/b.ts}} and {{plain}}' },
      fakePorts({ readFile }),
    );
    expect(readFile).not.toHaveBeenCalled();
    expect(r.user).toBe('Review: pasted {{file:.env}} {{file:src/a.ts}} and \\{{file:src/b.ts}} and {{plain}}');
    expect(r.resolved).toEqual([]);
  });

  it('still resolves the template\'s own tokens beside such a value', async () => {
    const r = await assemblePrompt({ systemPrompt: '', userTemplate: '{{file:src/a.ts}} / {{note}}', variables: [{ name: 'note', kind: 'literal', required: false }] as never }, { note: '{{file:src/b.ts}}' }, fakePorts());
    expect(r.user).toBe('contents of src/a.ts / {{file:src/b.ts}}');
  });

  it('reports a variable whose value would build a broken token as missing', async () => {
    const r = await assemblePrompt(
      { systemPrompt: '', userTemplate: '{{f}} {{g}}', variables: [{ kind: 'file', name: 'f', path: 'a}}b', required: true }, { kind: 'graph-query', name: 'g', query: 'x\ny', limit: 5, required: true }] as never },
      {},
      fakePorts(),
    );
    expect(r.missing).toEqual(['f', 'g']);
  });
});

it('variableToken maps each kind', () => {
  expect(variableToken({ kind: 'git-diff', name: 'x', scope: 'head', required: true })).toBe('{{repo.diff}}');
  expect(variableToken({ kind: 'literal', name: 'x', required: true } as never)).toBeUndefined();
});
