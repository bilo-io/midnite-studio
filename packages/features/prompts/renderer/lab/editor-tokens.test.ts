import { describe, expect, it } from 'vitest';

import { applyCompletion, completionContext, completionsFor, highlightSegments } from './editor-tokens';

describe('highlightSegments', () => {
  it('marks declared, undeclared, context and escaped runs and loses no text', () => {
    const text = 'Hi {{name}} and {{other}}: {{repo.diff:staged}} \\{{name}} \\{{file:a}} end';
    const segments = highlightSegments(text, new Set(['name']));
    expect(segments.map((s) => s.text).join('')).toBe(text);
    expect(segments.filter((s) => s.kind !== 'text').map((s) => [s.kind, s.text])).toEqual([
      ['variable', '{{name}}'],
      ['undeclared', '{{other}}'],
      ['context', '{{repo.diff:staged}}'],
      ['escaped', '\\{{name}}'],
      ['escaped', '\\{{file:a}}'],
    ]);
  });

  it('is one text segment for plain text, and nothing for empty text', () => {
    expect(highlightSegments('plain', new Set())).toEqual([{ kind: 'text', text: 'plain' }]);
    expect(highlightSegments('', new Set())).toEqual([]);
  });
});

describe('completionContext', () => {
  it('opens after an unclosed {{ and carries what is typed', () => {
    expect(completionContext('Say {{na', 8)).toEqual({ start: 6, query: 'na' });
    expect(completionContext('Say {{', 6)).toEqual({ start: 6, query: '' });
    expect(completionContext('{{file:src/a', 12)).toEqual({ start: 2, query: 'file:src/a' });
  });

  it('stays shut once closed, across a newline, after an escape, or with no braces', () => {
    expect(completionContext('{{name}} x', 10)).toBeNull();
    expect(completionContext('{{na\nme', 7)).toBeNull();
    expect(completionContext('\\{{na', 5)).toBeNull();
    expect(completionContext('plain', 5)).toBeNull();
  });
});

describe('completionsFor', () => {
  const vars = [{ name: 'focus' }, { name: 'file_list', label: 'Files' }];

  it('offers variables before context tokens, prefix matches first', () => {
    expect(completionsFor('', vars).map((c) => c.label).slice(0, 3)).toEqual(['focus', 'file_list', 'repo.tree']);
    expect(completionsFor('fi', vars).map((c) => c.label)).toEqual(['file_list', 'file:']);
    expect(completionsFor('diff', vars).map((c) => c.label)).toEqual(['repo.diff', 'repo.diff:staged', 'repo.diff:unstaged']);
  });

  it('drops an exact match that is already complete', () => {
    expect(completionsFor('focus', vars).map((c) => c.label)).toEqual([]);
  });
});

describe('applyCompletion', () => {
  it('replaces the query and closes the braces', () => {
    const text = 'Say {{fo and more';
    const ctx = completionContext(text, 8)!;
    expect(applyCompletion(text, 8, ctx, { label: 'focus', insert: 'focus', detail: '' })).toEqual({ text: 'Say {{focus}} and more', caret: 13 });
  });

  it('does not double existing closing braces', () => {
    const text = 'Say {{fo}}';
    const ctx = completionContext(text, 8)!;
    expect(applyCompletion(text, 8, ctx, { label: 'focus', insert: 'focus', detail: '' }).text).toBe('Say {{focus}}');
  });

  it('leaves an open token open for its argument', () => {
    const text = '{{fi';
    const ctx = completionContext(text, 4)!;
    expect(applyCompletion(text, 4, ctx, { label: 'file:', insert: 'file:', detail: '', open: true })).toEqual({ text: '{{file:', caret: 7 });
  });
});
