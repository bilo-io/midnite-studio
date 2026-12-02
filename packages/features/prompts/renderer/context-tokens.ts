/**
 * The dynamic context tokens a prompt template can carry (Phase 110 Theme B).
 *
 * Theme A's `{{name}}` placeholders are plain identifiers. A dynamic token has a dot or a colon in it —
 * `{{repo.tree}}`, `{{repo.diff:staged}}`, `{{file:src/a.ts}}`, `{{graph:Router}}` — so it is never read
 * as a placeholder by `substitutePromptVariables` and survives template rendering untouched, to be
 * resolved here afterwards. `\{{…}}` escapes a token exactly as it does a placeholder.
 */

export type RepoTokenName = 'repo.tree' | 'repo.diff' | 'repo.status' | 'repo.log';
export type ContextTokenKind = RepoTokenName | 'file' | 'graph';

export type DiffScope = 'all' | 'staged' | 'unstaged';

export interface ContextToken {
  kind: ContextTokenKind;
  /** The text after the colon, trimmed. Empty for a bare token. */
  arg: string;
  /** The token exactly as written, braces included. */
  raw: string;
  /** Offset of `raw` in the source text. */
  index: number;
}

const TOKEN = /(\\?)\{\{\s*(repo\.(?:tree|diff|status|log)|file|graph)(?::([^}\n]*))?\s*\}\}/g;

/** Every unescaped dynamic token in `text`, in order of appearance (repeats included). */
export function findContextTokens(text: string): ContextToken[] {
  const found: ContextToken[] = [];
  for (const match of text.matchAll(TOKEN)) {
    const [raw, escape, kind, arg] = match;
    if (escape || !kind) continue;
    found.push({ kind: kind as ContextTokenKind, arg: (arg ?? '').trim(), raw, index: match.index });
  }
  return found;
}

/** Replace each unescaped token with `replace(token)`; an escaped one loses its backslash and stays literal. */
export function replaceContextTokens(text: string, replace: (token: ContextToken) => string): string {
  return text.replace(TOKEN, (raw: string, escape: string, kind: string, arg: string | undefined, index: number) => {
    if (escape) return raw.slice(1);
    return replace({ kind: kind as ContextTokenKind, arg: (arg ?? '').trim(), raw, index });
  });
}

/** The key two tokens share when they would resolve to the same text. */
export function contextTokenKey(token: Pick<ContextToken, 'kind' | 'arg'>): string {
  return `${token.kind}\u0000${token.arg}`;
}

/** `{{repo.diff}}` takes `staged` or `unstaged`; anything else is a problem the caller reports. */
export function parseDiffScope(arg: string): DiffScope | null {
  if (arg === '') return 'all';
  const lower = arg.toLowerCase();
  return lower === 'staged' || lower === 'unstaged' ? lower : null;
}

/** A repo-relative path: not empty, not absolute, no NUL, never climbing out with `..`. */
export function isRepoRelativePath(path: string): boolean {
  if (path === '' || path.includes('\u0000') || path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)) return false;
  return !path.split(/[\\/]/).includes('..');
}

/**
 * Make `value` inert to {@link replaceContextTokens}: every token-shaped run in it (escaped or not) gets one
 * more backslash, which the resolver strips again, so the text comes out exactly as typed and never reads a file.
 * Used on values a person supplied, so only the template's own tokens are ever resolved.
 */
export function escapeContextTokens(value: string): string {
  return value.replace(TOKEN, (raw: string) => `\\${raw}`);
}
