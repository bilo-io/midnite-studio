import { describe, expect, it } from 'vitest';

import { escapeContextTokens, findContextTokens, isRepoRelativePath, parseDiffScope, replaceContextTokens } from './context-tokens';

describe('findContextTokens', () => {
  it('reads every dynamic token with its argument', () => {
    const found = findContextTokens('A {{repo.tree}} B {{ repo.diff:staged }} C {{file:src/a.ts}} D {{graph:Router}} E {{repo.log:5}}');
    expect(found.map((t) => [t.kind, t.arg])).toEqual([
      ['repo.tree', ''],
      ['repo.diff', 'staged'],
      ['file', 'src/a.ts'],
      ['graph', 'Router'],
      ['repo.log', '5'],
    ]);
  });

  it('ignores plain placeholders, unknown tokens and escaped ones', () => {
    expect(findContextTokens('{{name}} {{repo.nope}} {{files:x}} \\{{repo.tree}}')).toEqual([]);
  });
});

describe('replaceContextTokens', () => {
  it('replaces tokens and unescapes escaped ones', () => {
    expect(replaceContextTokens('{{file:a}} \\{{file:b}}', (t) => `<${t.arg}>`)).toBe('<a> {{file:b}}');
  });
});

describe('helpers', () => {
  it('parseDiffScope', () => {
    expect(parseDiffScope('')).toBe('all');
    expect(parseDiffScope('Staged')).toBe('staged');
    expect(parseDiffScope('head')).toBeNull();
  });
  it('isRepoRelativePath refuses escapes', () => {
    expect(isRepoRelativePath('a/b.ts')).toBe(true);
    for (const bad of ['', '/etc/passwd', '../x', 'a/../../x', 'C:\\x', 'a\u0000b']) expect(isRepoRelativePath(bad)).toBe(false);
  });
});

describe('escapeContextTokens', () => {
  it('makes a value come back exactly as typed through replaceContextTokens', () => {
    for (const value of ['{{file:.env}}', '\\{{file:.env}}', 'a {{repo.tree}} b {{name}} \\{{x}}', 'no tokens']) {
      expect(findContextTokens(escapeContextTokens(value))).toEqual([]);
      expect(replaceContextTokens(escapeContextTokens(value), () => 'LEAK')).toBe(value);
    }
  });
});
