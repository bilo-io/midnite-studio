import type { SettingsPageId } from '../domain/view';
import type { SettingValueKind } from './setting-spec';

/**
 * Phase 114 Theme D — the spoken grammar over every registry setting.
 *
 * Pure and data-driven: it reads the rows `CompanionVocabulary.settings` and
 * `.pageOnlySettings` carry (built from the registry by `settingVocabularyRows`),
 * never the registry itself, so `companion.ts` can call it without importing the
 * page files that import `companion.ts`. Phase 109's hand-written companion
 * phrases run before it and keep precedence; this only ever answers a line they
 * passed on.
 *
 * Every noun is matched **whole**: "turn the minimap off" names the row whose
 * label or alias is exactly "minimap". A phrase several rows answer to ("font
 * size") names the first and lists the rest as `alternatives`; the hand-off
 * picks the page on screen or asks.
 */

/** The part of a vocabulary row the grammar reads. */
export type SettingGrammarRow = {
  key: string;
  label: string;
  aliases: readonly string[];
  value?: SettingValueKind | undefined;
  page?: SettingsPageId | null | undefined;
};

/** A `never`-tier row: its name is known so it can be refused by name. */
export type SettingGrammarPageOnlyRow = {
  key: string;
  label: string;
  aliases: readonly string[];
  page: SettingsPageId | null;
};

export type SettingGrammarIntent =
  | {
      kind: 'setting';
      key: string;
      value: unknown;
      op?: 'toggle' | 'step';
      alternatives?: string[];
      /** The value as said, so a pick among `alternatives` can read it against that row's own kind. */
      said?: string;
    }
  | { kind: 'settingRead'; key: string; ask: 'value' | 'help'; alternatives?: string[] }
  | { kind: 'settingsHere' }
  | { kind: 'pageOnlySetting'; key: string; page?: SettingsPageId };

/** How many other matches an ambiguous phrase carries — the chips shown are capped at five anyway. */
const MAX_ALTERNATIVES = 4;

/** "the", "my", "your", "a" off the front and "setting"/"option" off the end of a noun phrase. */
export function settingNoun(phrase: string): string {
  return phrase
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/^(?:(?:the|my|your|a|an|app's|app)\s+)+/, '')
    .replace(/\s+(?:setting|settings|option|preference|switch|toggle)$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const namesOf = (row: { label: string; aliases: readonly string[] }): string[] => [
  settingNoun(row.label),
  ...row.aliases.map(settingNoun),
];

/** Every row whose label or an alias is exactly `noun`, in row order. */
function rowsNamed<R extends { label: string; aliases: readonly string[] }>(rows: readonly R[], noun: string): R[] {
  const want = settingNoun(noun);
  if (want === '') return [];
  return rows.filter((row) => namesOf(row).includes(want));
}

/** One key, and the others the phrase could also have meant. */
function pick<R extends { key: string }>(matches: readonly R[]): { key: string; alternatives?: string[] } {
  const [first, ...rest] = matches;
  const alternatives = rest.slice(0, MAX_ALTERNATIVES).map((row) => row.key);
  return alternatives.length > 0 ? { key: first!.key, alternatives } : { key: first!.key };
}

// --- spoken values -----------------------------------------------------------

const UNITS: Readonly<Record<string, number>> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, a: 1, an: 1,
};
const TENS: Readonly<Record<string, number>> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

/** "14", "1.5", "fourteen", "twenty five", "a hundred" — or `null`. */
export function spokenNumber(text: string): number | null {
  const s = text.trim().toLowerCase().replace(/-/g, ' ');
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s);
  const words = s.split(/\s+/).filter((w) => w !== 'and');
  if (words.length === 0) return null;
  let total = 0;
  let current = 0;
  for (const word of words) {
    if (word in UNITS) current += UNITS[word]!;
    else if (word in TENS) current += TENS[word]!;
    else if (word === 'hundred') current = (current || 1) * 100;
    else if (word === 'thousand') {
      total += (current || 1) * 1000;
      current = 0;
    } else return null;
  }
  return total + current;
}

const TRUE_WORDS = new Set(['on', 'true', 'yes', 'enabled', 'shown', 'visible']);
const FALSE_WORDS = new Set(['off', 'false', 'no', 'disabled', 'hidden']);
const NULL_WORDS = new Set(['none', 'nothing', 'default', 'unset', 'blank']);

/** A value said aloud, as the row's kind stores it — or `undefined` when it does not fit. */
export function spokenSettingValue(kind: SettingValueKind, said: string): unknown {
  const text = said.trim().replace(/^["'“]|["'”]$/g, '').trim();
  const lower = text.toLowerCase();
  if ('nullable' in kind && kind.nullable && NULL_WORDS.has(lower)) return null;
  switch (kind.kind) {
    case 'bool':
      if (TRUE_WORDS.has(lower)) return true;
      if (FALSE_WORDS.has(lower)) return false;
      return undefined;
    case 'enum': {
      const byWord = (value: string): boolean =>
        value.toLowerCase() === lower || (kind.spoken[value] ?? '').toLowerCase() === lower;
      return kind.values.find(byWord);
    }
    case 'number': {
      const m = /^(.+?)\s*(percent|%|px|pixels?|ms|milliseconds?|seconds?|secs?|minutes?|mins?|days?|x|times)?$/.exec(lower);
      if (!m) return undefined;
      const n = spokenNumber(m[1] ?? '');
      if (n === null) return undefined;
      const unit = m[2] ?? '';
      if (kind.spokenUnit === 'percent') return /^(?:percent|%)$/.test(unit) || n > 1 ? n / 100 : n;
      if (kind.spokenUnit === 'ms') {
        if (/^min/.test(unit)) return n * 60_000;
        if (/^(?:s|sec)/.test(unit)) return n * 1000;
        if (/^(?:ms|milli)/.test(unit)) return n;
        // No unit: the page says minutes for a minute-stepped key and seconds otherwise.
        return n * (kind.step >= 60_000 ? 60_000 : 1000);
      }
      return n;
    }
    case 'text':
      return text === '' ? undefined : text;
    case 'list':
      return undefined;
  }
}

// --- the phrases -------------------------------------------------------------

const SET = /^(?:set|change|make|put)\s+(.+?)\s+(?:to|at)\s+(.+)$/i;
const TURN_TAIL = /^(?:turn|switch|flip)\s+(.+?)\s+(on|off)$/i;
const TURN_HEAD = /^(?:turn|switch|flip)\s+(on|off)\s+(.+)$/i;
const ENABLE = /^(enable|disable|allow|disallow|stop allowing)\s+(.+)$/i;
/** "Set my passcode", "change the API key" — no value said, so only ever a page-only refusal. */
const SET_BARE = /^(?:set|change|reset|update|edit)\s+(?:up\s+)?(.+)$/i;
const TOGGLE = /^toggle\s+(.+)$/i;
const STEP_TAIL = /^(?:turn\s+)?(.+?)\s+(up|down)$/i;
const STEP_HEAD = /^(increase|decrease|raise|lower|bump up|bump down|reduce)\s+(.+)$/i;
const POSSESSIVE = /^(?:my|your)\s/i;
const HIDE_SHOW = /^(hide|show)\s+(.+)$/i;
const RAIL = /^(hide|show|remove|restore|unhide)\s+(.+?)\s+(?:from|in|on|to|back to|back in)\s+(?:the\s+)?(?:rail|sidenav|side nav|sidebar|nav|navigation)$/i;
const USE = /^use\s+(.+?)(?:\s+(?:for|as)\s+(.+))?$/i;
const READ_SET_TO = /^(?:what(?:'s| is)|how(?:'s| is))\s+(.+?)\s+set(?:\s+to)?$/i;
const READ_WHAT = /^what(?:'s| is)\s+(.+?)(?:\s+(?:right\s+)?now)?$/i;
const READ_HELP = /^(?:what\s+does\s+(.+?)\s+do|what(?:'s| is)\s+(.+?)\s+for|explain\s+(.+))$/i;
const HERE = /^(?:what(?:'s| is)\s+(?:in\s+here|on\s+this\s+page|on\s+here|in\s+this\s+section)|what\s+can\s+i\s+(?:change|set)\s+here|read\s+(?:me\s+)?this\s+(?:page|section))$/i;

type Rows = readonly SettingGrammarRow[];
type NeverRows = readonly SettingGrammarPageOnlyRow[];

/** The page-only refusal for a noun only a `never` row answers to. */
function pageOnly(neverRows: NeverRows, noun: string): SettingGrammarIntent | null {
  const match = rowsNamed(neverRows, noun)[0];
  if (match === undefined) return null;
  return match.page === null ? { kind: 'pageOnlySetting', key: match.key } : { kind: 'pageOnlySetting', key: match.key, page: match.page };
}

/** Rows of one value kind named `noun`; a `never` row by that name is a refusal. */
function named(
  rows: Rows,
  neverRows: NeverRows,
  noun: string,
  accepts: (row: SettingGrammarRow) => boolean,
): { rows: SettingGrammarRow[] } | { refusal: SettingGrammarIntent } | null {
  const matches = rowsNamed(rows, noun).filter(accepts);
  if (matches.length > 0) return { rows: matches };
  const refusal = rowsNamed(rows, noun).length === 0 ? pageOnly(neverRows, noun) : null;
  return refusal ? { refusal } : null;
}

const isBool = (row: SettingGrammarRow): boolean => row.value?.kind === 'bool';
const isNumber = (row: SettingGrammarRow): boolean => row.value?.kind === 'number';
const hasKind = (row: SettingGrammarRow): boolean => row.value !== undefined;

function boolChange(rows: Rows, neverRows: NeverRows, noun: string, on: boolean): SettingGrammarIntent | null {
  const found = named(rows, neverRows, noun, isBool);
  if (found === null) return null;
  if ('refusal' in found) return found.refusal;
  return { kind: 'setting', ...pick(found.rows), value: on };
}

/**
 * The explicit-verb and read phrases: "set X to Y", "turn X on/off", "toggle X",
 * "X up/down", "hide X from the rail", "what's X set to?", "what does X do?",
 * "what's in here?". Anchored and whole-noun, so `parseIntent` can run them
 * before `navigate` without a view keyword ever reading as a setting.
 */
export function matchSettingPhrase(core: string, rows: Rows, neverRows: NeverRows = []): SettingGrammarIntent | null {
  const line = core.trim();
  if (line === '') return null;

  if (HERE.test(line)) return { kind: 'settingsHere' };

  // "What's my name?" asks about the person, not a setting: a read never takes a possessive noun.
  const help = READ_HELP.exec(line);
  if (help && !POSSESSIVE.test(help[1] ?? help[2] ?? help[3] ?? '')) {
    const matches = rowsNamed(rows, help[1] ?? help[2] ?? help[3] ?? '');
    if (matches.length > 0) return { kind: 'settingRead', ask: 'help', ...pick(matches) };
  }
  const read = READ_SET_TO.exec(line) ?? READ_WHAT.exec(line);
  if (read && !POSSESSIVE.test(read[1] ?? '')) {
    const matches = rowsNamed(rows, read[1] ?? '').filter(hasKind);
    if (matches.length > 0) return { kind: 'settingRead', ask: 'value', ...pick(matches) };
  }

  const rail = RAIL.exec(line);
  if (rail) {
    const show = !/^(?:hide|remove)$/i.test(rail[1] ?? '');
    const view = settingNoun(rail[2] ?? '');
    for (const noun of [`${view} in the rail`, `${view} in the sidenav`]) {
      const change = boolChange(rows, neverRows, noun, show);
      if (change) return change;
    }
  }

  // "Hide the CI column" — a switch whose name is the thing shown.
  const hideShow = HIDE_SHOW.exec(line);
  if (hideShow) {
    const found = named(rows, [], hideShow[2] ?? '', isBool);
    if (found !== null && 'rows' in found) return { kind: 'setting', ...pick(found.rows), value: /^show$/i.test(hideShow[1] ?? '') };
  }

  const turnTail = TURN_TAIL.exec(line);
  if (turnTail) {
    const change = boolChange(rows, neverRows, turnTail[1] ?? '', /^on$/i.test(turnTail[2] ?? ''));
    if (change) return change;
  }
  const turnHead = TURN_HEAD.exec(line);
  if (turnHead) {
    const change = boolChange(rows, neverRows, turnHead[2] ?? '', /^on$/i.test(turnHead[1] ?? ''));
    if (change) return change;
  }
  const enable = ENABLE.exec(line);
  if (enable) {
    const change = boolChange(rows, neverRows, enable[2] ?? '', /^(?:enable|allow)$/i.test(enable[1] ?? ''));
    if (change) return change;
  }
  const toggle = TOGGLE.exec(line);
  if (toggle) {
    const found = named(rows, neverRows, toggle[1] ?? '', isBool);
    if (found !== null) return 'refusal' in found ? found.refusal : { kind: 'setting', ...pick(found.rows), value: null, op: 'toggle' };
  }

  const stepTail = STEP_TAIL.exec(line);
  const stepHead = STEP_HEAD.exec(line);
  const step = stepTail
    ? { noun: stepTail[1] ?? '', up: /^up$/i.test(stepTail[2] ?? '') }
    : stepHead
      ? { noun: stepHead[2] ?? '', up: /^(?:increase|raise|bump up)$/i.test(stepHead[1] ?? '') }
      : null;
  if (step) {
    const found = named(rows, neverRows, step.noun, isNumber);
    if (found !== null) {
      if ('refusal' in found) return found.refusal;
      const first = found.rows[0]!;
      const size = first.value?.kind === 'number' ? first.value.step : 1;
      return { kind: 'setting', ...pick(found.rows), value: step.up ? size : -size, op: 'step' };
    }
  }

  const set = SET.exec(line);
  if (set) {
    const found = named(rows, neverRows, set[1] ?? '', hasKind);
    if (found !== null) {
      if ('refusal' in found) return found.refusal;
      // Only the rows the value fits — "set font size to 14" never names a text field called that.
      const fits = found.rows
        .map((row) => ({ row, value: spokenSettingValue(row.value!, set[2] ?? '') }))
        .filter((entry) => entry.value !== undefined);
      const first = fits[0];
      if (first !== undefined) {
        return { kind: 'setting', ...pick(fits.map((entry) => entry.row)), value: first.value, said: (set[2] ?? '').trim() };
      }
    }
  }

  const bare = SET_BARE.exec(line);
  if (bare && rowsNamed(rows, bare[1] ?? '').length === 0) {
    const refusal = pageOnly(neverRows, bare[1] ?? '');
    if (refusal) return refusal;
  }
  return null;
}

/**
 * "Use dark", "use compact for density" — an enum value by its spoken name.
 * Run late (after `run`, a voice and an agent have passed on the line), since a
 * bare value name is the loosest shape the grammar accepts.
 */
export function matchSettingUsePhrase(core: string, rows: Rows): SettingGrammarIntent | null {
  const use = USE.exec(core.trim());
  if (!use) return null;
  const text = settingNoun(use[1] ?? '');
  const forNoun = use[2];
  const candidates = forNoun === undefined ? rows : rowsNamed(rows, forNoun);
  const hits: { row: SettingGrammarRow; value: unknown }[] = [];
  for (const row of candidates) {
    if (row.value?.kind !== 'enum') continue;
    // "use dark", "use dark theme", "use the theme dark".
    const options = forNoun === undefined ? [text, ...namesOf(row).flatMap((name) => stripName(text, name))] : [text];
    for (const option of options) {
      const value = spokenSettingValue(row.value, option);
      if (value !== undefined && value !== null) {
        hits.push({ row, value });
        break;
      }
    }
  }
  const first = hits[0];
  if (first === undefined) return null;
  return { kind: 'setting', ...pick(hits.map((hit) => hit.row)), value: first.value, said: text };
}

/** `text` without `name` at its start or end, when it is there. */
function stripName(text: string, name: string): string[] {
  if (name === '' || name === text) return [];
  if (text.startsWith(`${name} `)) return [text.slice(name.length + 1)];
  if (text.endsWith(` ${name}`)) return [text.slice(0, -name.length - 1)];
  return [];
}

