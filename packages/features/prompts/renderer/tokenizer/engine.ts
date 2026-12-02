/**
 * The offline token estimator (Phase 110 Theme C).
 *
 * No tokenizer vocabulary ships here (cl100k alone is a 1.6 MB merge table, and the Claude and Llama ones are not
 * public or not small), so a count is an *estimate*: the text is cut into pieces the way a BPE pre-tokenizer cuts it
 * (words, digit groups of up to three, punctuation runs, whitespace runs), each piece is costed by a small model,
 * and the total is scaled by a per-tokenizer ratio against cl100k. Pure, synchronous, no I/O, so it runs the same
 * in the renderer, a worker and bare vitest.
 *
 * Accuracy is a heuristic's: see `engine.test.ts` for the reference counts it is held to. Treat a result as
 * "about", never as a billing figure.
 */

export type TokenizerId = 'cl100k' | 'o200k' | 'claude' | 'llama3';

export interface TokenizerInfo {
  id: TokenizerId;
  label: string;
  /** Which model families use it, for the picker's hint. */
  family: string;
  /** Latin word of up to this many letters is one token. */
  wordChars: number;
  /** Characters per extra token once a word runs past `wordChars`. */
  subwordChars: number;
  /** Tokens per CJK / kana / hangul character. */
  cjkPerChar: number;
  /** Tokens per character of other non-Latin letters (Cyrillic, Greek, Arabic, Devanagari …). */
  otherScriptPerChar: number;
  /** Multiplier applied to the whole piece-wise total (cl100k is 1). */
  ratio: number;
}

export const TOKENIZERS: Readonly<Record<TokenizerId, TokenizerInfo>> = {
  cl100k: { id: 'cl100k', label: 'cl100k (GPT-4)', family: 'GPT-4, GPT-3.5', wordChars: 7, subwordChars: 3.5, cjkPerChar: 1.2, otherScriptPerChar: 0.55, ratio: 1 },
  o200k: { id: 'o200k', label: 'o200k (GPT-4o)', family: 'GPT-4o, GPT-5, o-series', wordChars: 8, subwordChars: 4, cjkPerChar: 0.8, otherScriptPerChar: 0.4, ratio: 0.95 },
  claude: { id: 'claude', label: 'Claude', family: 'Claude 3 and later', wordChars: 6, subwordChars: 3.2, cjkPerChar: 1.3, otherScriptPerChar: 0.6, ratio: 1.12 },
  llama3: { id: 'llama3', label: 'Llama 3', family: 'Llama 3, Ollama models', wordChars: 8, subwordChars: 3.8, cjkPerChar: 0.9, otherScriptPerChar: 0.45, ratio: 0.98 },
};

export const TOKENIZER_IDS = Object.keys(TOKENIZERS) as TokenizerId[];

/** The guard-rail the budget truncation (Theme B) has always used: one token per this many characters. */
export const CHARS_PER_TOKEN = 4;

/** The cheap, model-free estimate. One definition, shared with `context-budget.ts` so there is one notion of it. */
export function estimateTokensFast(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

// A GPT-style pre-tokenizer, simplified: contractions, a letter run with its leading space, a digit group of up to
// three, a punctuation run, newlines, then other whitespace.
// `\s+` takes the last space before a word (GPT's `\s+(?!\S)` leaves it): at most one token of slack per whitespace run.
const PIECE = /'(?:[sdmt]|ll|ve|re)| ?[\p{L}\p{M}]+| ?\p{N}{1,3}| ?[^\s\p{L}\p{M}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+/gu;
const isCjk = (c: number): boolean => (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xa960 && c <= 0xa97f) || (c >= 0xac00 && c <= 0xd7af) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xffef);
const isLatin = (c: number): boolean => (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || (c >= 0xc0 && c <= 0x24f && c !== 0xd7 && c !== 0xf7);

function wordTokens(word: string, t: TokenizerInfo): number {
  let latin = 0;
  let cjk = 0;
  let other = 0;
  for (const ch of word) {
    const c = ch.codePointAt(0) ?? 0;
    if (isCjk(c)) cjk++;
    else if (isLatin(c)) latin++;
    else if (c >= 0x300 && c <= 0x36f) continue;
    else other++;
  }
  let tokens = cjk * t.cjkPerChar + other * t.otherScriptPerChar;
  if (latin > 0) tokens += latin <= t.wordChars ? 1 : 1 + Math.ceil((latin - t.wordChars) / t.subwordChars);
  return tokens;
}

function pieceTokens(piece: string, t: TokenizerInfo): number {
  if (/^'(?:[sdmt]|ll|ve|re)$/.test(piece)) return 1;
  const body = piece.startsWith(' ') ? piece.slice(1) : piece;
  if (body === '') return 1;
  if (/^[\p{L}\p{M}]/u.test(body)) return wordTokens(body, t);
  if (/^\p{N}/u.test(body)) return 1;
  if (/^\s/.test(body)) return 1;
  // Punctuation and symbols. An astral code point (emoji) falls back to UTF-8 bytes: about two tokens.
  let tokens = 0;
  let run = 0;
  for (const ch of body.replace(/[\r\n]+$/, '')) {
    if ((ch.codePointAt(0) ?? 0) > 0xffff) {
      tokens += 2;
      continue;
    }
    run++;
  }
  tokens += Math.ceil(run / 2);
  if (/[\r\n]$/.test(body)) tokens += 1;
  return Math.max(1, tokens);
}

/** The estimated token count of `text` under one tokenizer. Always a non-negative integer; 0 only for ''. */
export function estimateTokensFor(text: string, tokenizer: TokenizerId = 'cl100k'): number {
  if (text === '') return 0;
  const t = TOKENIZERS[tokenizer];
  let total = 0;
  for (const match of text.matchAll(PIECE)) total += pieceTokens(match[0], t);
  return Math.max(1, Math.round(total * t.ratio));
}

export type TokenCounts = Readonly<Record<TokenizerId, number>>;

/** Every tokenizer's count for `text`, in one pass per tokenizer. */
export function estimateAll(text: string): TokenCounts {
  return { cl100k: estimateTokensFor(text, 'cl100k'), o200k: estimateTokensFor(text, 'o200k'), claude: estimateTokensFor(text, 'claude'), llama3: estimateTokensFor(text, 'llama3') };
}
