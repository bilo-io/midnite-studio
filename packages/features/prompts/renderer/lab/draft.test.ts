import { describe, expect, it } from 'vitest';

import { PROMPT_LIMITS, type PromptRunBookmark, type PromptTemplate } from '@midnite/studio-shared';

import {
  blankTemplate,
  changeVariableKind,
  combinedPrompt,
  declareMissing,
  draftKey,
  duplicateTemplate,
  markdownFileName,
  slugify,
  toMarkdown,
  uniqueId,
  validateDraft,
  withBookmark,
} from './draft';

const template = (over: Partial<PromptTemplate> = {}): PromptTemplate => ({ ...blankTemplate('review'), title: 'Review', ...over });

describe('ids and keys', () => {
  it('slugifies titles within the id cap', () => {
    expect(slugify('Code Review: Staged!')).toBe('code-review-staged');
    expect(slugify('  ')).toBe('');
    expect(slugify('a'.repeat(200)).length).toBe(PROMPT_LIMITS.idLength);
  });

  it('picks an id not already taken', () => {
    expect(uniqueId('review', new Set())).toBe('review');
    expect(uniqueId('review', new Set(['review', 'review-2']))).toBe('review-3');
    expect(uniqueId('', new Set())).toBe('prompt');
  });

  it('keys repo templates by repository, library ones not', () => {
    expect(draftKey('repo', 'r1', 'x')).not.toBe(draftKey('repo', 'r2', 'x'));
    expect(draftKey('user', 'r1', 'x')).toBe(draftKey('user', 'r2', 'x'));
  });
});

describe('editing', () => {
  it('declares every undeclared placeholder as a literal, once', () => {
    const t = template({ userTemplate: '{{a}} {{b}} {{a}} {{repo.tree}}', variables: [{ name: 'b', kind: 'literal', required: true }] });
    expect(declareMissing(t).variables.map((v) => [v.name, v.kind])).toEqual([
      ['b', 'literal'],
      ['a', 'literal'],
    ]);
  });

  it('keeps name and flags when a variable changes kind', () => {
    const next = changeVariableKind({ name: 'd', kind: 'literal', required: false, label: 'Diff', default: 'x' }, 'git-diff');
    expect(next).toEqual({ name: 'd', kind: 'git-diff', required: false, label: 'Diff', scope: 'staged' });
  });

  it('duplicates without timestamps', () => {
    const copy = duplicateTemplate(template({ createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' }), 'review-copy');
    expect(copy.id).toBe('review-copy');
    expect(copy.title).toBe('Review (copy)');
    expect(copy.createdAt).toBeUndefined();
    expect(copy.updatedAt).toBeUndefined();
  });

  it('validates through the shared schema', () => {
    expect(validateDraft(template()).ok).toBe(true);
    const bad = validateDraft(template({ id: 'Not Valid' }));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.message).toMatch(/^id:/);
  });
});

describe('output', () => {
  it('puts the system part first, and omits it when empty', () => {
    expect(combinedPrompt({ system: 'sys', user: 'usr' })).toBe('sys\n\nusr');
    expect(combinedPrompt({ system: '  ', user: 'usr' })).toBe('usr');
  });

  it('exports Markdown with a fence longer than any backtick run inside', () => {
    const md = toMarkdown(
      template({ description: 'Desc', tags: ['a'], userTemplate: 'x ```` y', variables: [{ name: 'f', kind: 'file', required: true, path: 'a|b.ts' }] }),
      { system: '', user: 'assembled' },
    );
    expect(md).toContain('# Review');
    expect(md).toContain('`````text\nx ```` y\n`````');
    expect(md).toContain('| `f` | file | yes | file a\\|b.ts |');
    expect(md).toContain('## Assembled prompt');
    expect(md.endsWith('\n')).toBe(true);
    expect(markdownFileName({ id: 'review' })).toBe('review.md');
  });
});

describe('withBookmark', () => {
  const mark = (id: string, output = 'ok'): PromptRunBookmark => ({
    id, at: '2026-12-02T10:00:00.000Z', engine: 'ollama', model: 'llama3', label: 'llama3', output, note: '', ttftMs: 1, totalMs: 2, estimatedTokens: 1, reportedTokens: null,
  });

  it('appends newest last and keeps at most the cap', () => {
    let t = template();
    for (let i = 0; i < PROMPT_LIMITS.history + 3; i++) t = withBookmark(t, mark(`b${i}`));
    expect(t.history).toHaveLength(PROMPT_LIMITS.history);
    expect(t.history?.at(-1)?.id).toBe(`b${PROMPT_LIMITS.history + 2}`);
    expect(validateDraft(t).ok).toBe(true);
  });

  it('drops the oldest while the saved file would pass the size cap', () => {
    let t = template({ systemPrompt: '語'.repeat(190_000), userTemplate: '語'.repeat(100_000) });
    for (let i = 0; i < 10; i++) t = withBookmark(t, mark(`b${i}`, '語'.repeat(PROMPT_LIMITS.historyOutputLength)));
    const bytes = new TextEncoder().encode(JSON.stringify(t, null, 2)).length;
    expect(bytes).toBeLessThanOrEqual(PROMPT_LIMITS.fileBytes);
    expect(t.history!.length).toBeLessThan(10);
    expect(t.history!.at(-1)!.id).toBe('b9');
  });

  it('leaves the history out of a duplicate', () => {
    expect(duplicateTemplate(withBookmark(template(), mark('b')), 'copy').history).toBeUndefined();
  });
});
