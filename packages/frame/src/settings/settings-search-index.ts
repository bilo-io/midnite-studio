import type { SettingSpec, SettingsPageId } from '@midnite/studio-shared';

import { CHORDS_PAGE_ID, type SettingsPageDef, type SettingsPageKey } from './settings-pages';
import { SETTINGS_SECTIONS, type SettingsSection } from './settings-sections';
import type { SettingsSearchEntry } from './settings-search';

/**
 * The settings search index — built, never scraped. Three registries already describe every page and
 * are held to the DOM by their own tests, so the index composes them instead of keeping a fourth list:
 *
 * - the page list itself (label), plus {@link SETTINGS_PAGE_KEYWORDS} below — the words people use for
 *   a page that its title does not say ("dark" → Appearance, "shortcut" → Keyboard shortcuts);
 * - {@link SETTINGS_SECTIONS} — each page's section headings and their keywords, stamped on the page as
 *   `data-settings-section` (`settings-sections.test.ts`);
 * - the setting specs (`shared`'s `SETTING_SPECS`, plus whatever a composer adds) — each control's
 *   label, help text and aliases, stamped as `data-setting-key` (`settings-controls.test.tsx`).
 *
 * `settings-search-index.test.ts` fails when a page contributes nothing beyond its title.
 */

/**
 * Synonyms for each page, matched like a label's words but ranked below them. A `Record` over every
 * `SettingsPageId`, so a new page does not typecheck until it says what people will search it by.
 */
export const SETTINGS_PAGE_KEYWORDS: Record<
  SettingsPageId | typeof CHORDS_PAGE_ID,
  readonly string[]
> = {
  account: ['sign in', 'login', 'profile', 'subscription', 'plan', 'billing', 'team'],
  appearance: [
    'theme',
    'dark mode',
    'light mode',
    'colour',
    'color',
    'font',
    'look',
    'wallpaper',
    'accent',
  ],
  features: ['enable', 'disable', 'toggle', 'modules', 'turn off', 'turn on'],
  activity: ['status colours', 'agent status', 'busy', 'idle', 'indicator'],
  privacy: ['location', 'telemetry', 'tracking', 'crash reports', 'analytics'],
  permissions: [
    'macos',
    'screen recording',
    'microphone',
    'camera',
    'accessibility',
    'full disk access',
  ],
  sidebar: ['rail', 'navigation', 'sidenav', 'menu', 'hide views', 'reorder'],
  search: ['find', 'search defaults', 'grep'],
  screenLock: ['lock', 'screensaver', 'idle', 'password', 'away'],
  graph: ['commit graph', 'history', 'lanes', 'log', 'density', 'columns'],
  diff: ['changes', 'side by side', 'unified', 'split', 'whitespace'],
  reviews: ['pull requests', 'pr', 'code review', 'comments'],
  gitSafety: ['force push', 'lease', 'destructive', 'protect'],
  trashSafety: ['delete', 'recycle', 'empty trash', 'bin'],
  terminal: ['shell', 'console', 'pty', 'font size', 'scrollback', 'xterm'],
  browser: ['web', 'links', 'downloads', 'cookies', 'spellcheck', 'preview'],
  apiClient: ['http', 'rest', 'requests', 'postman', 'timeout'],
  workflows: ['automation', 'pipelines', 'runs', 'gates'],
  projects: ['tasks', 'issues', 'board', 'kanban', 'projects'],
  media: ['video', 'images', 'audio', 'music', 'maps', 'games'],
  ollama: ['local models', 'llm', 'offline ai', 'llama'],
  agent: ['ai', 'claude', 'codex', 'copilot', 'cli agents', 'loops', 'models', 'install'],
  companion: ['voice', 'assistant', 'speech', 'microphone', 'personality'],
  mcp: ['model context protocol', 'tools', 'server', 'agents steer'],
  'web-apps': ['third party', 'integrations', 'apps'],
  accounts: ['github', 'gitlab', 'bitbucket', 'azure', 'forge', 'token', 'login'],
  cli: ['command line', 'terminal command', 'path', 'install cli'],
  updates: ['upgrade', 'version', 'release', 'auto update'],
  health: ['diagnostics', 'doctor', 'status', 'toolchain', 'git version'],
  monitor: ['cpu', 'memory', 'ram', 'metrics', 'performance', 'diagnostics'],
  vanguard: ['security', 'antivirus', 'malware', 'scan', 'quarantine', 'guardian'],
  midniteGit: ['forgejo', 'local forge', 'git server', 'self hosted'],
  startup: ['company', 'catalog', 'agents', 'ai', 'runway'],
  optimizer: ['cleanup', 'disk space', 'caches', 'node modules', 'free space'],
  [CHORDS_PAGE_ID]: ['shortcuts', 'keybindings', 'hotkeys', 'keyboard', 'chords', 'keymap'],
};

export type BuildSettingsSearchIndexOptions = {
  /** The pages to index, as the view lists them. */
  pages: readonly Pick<SettingsPageDef, 'id' | 'label'>[];
  /** Setting specs whose controls the index points at. Specs on pages not in `pages` are skipped. */
  specs?: readonly Pick<
    SettingSpec,
    'key' | 'label' | 'help' | 'aliases' | 'page' | 'section' | 'noControl'
  >[];
};

/**
 * Help text without its provenance notes — "(Phase 84 Theme B)" is for contributors, and left in, a
 * search for "theme" would find every control a phase's theme happened to touch.
 */
export const userFacingHelp = (help: string): string =>
  help.replace(/\s*\((?:Phase|Decision)\b[^)]*\)/g, '').trim();

const sectionsOf = (id: SettingsPageKey): readonly SettingsSection[] =>
  (SETTINGS_SECTIONS as Partial<Record<string, readonly SettingsSection[]>>)[id] ?? [];

/** Every searchable entry for `pages`, in page order: the page, then its sections, then its controls. */
export function buildSettingsSearchIndex({
  pages,
  specs = [],
}: BuildSettingsSearchIndexOptions): SettingsSearchEntry[] {
  const out: SettingsSearchEntry[] = [];
  for (const page of pages) {
    const sections = sectionsOf(page.id);
    const sectionLabel = new Map(sections.map((s) => [s.id, s.label]));
    out.push({
      id: `page:${page.id}`,
      pageId: page.id,
      kind: 'page',
      label: page.label,
      keywords:
        (SETTINGS_PAGE_KEYWORDS as Partial<Record<string, readonly string[]>>)[page.id] ?? [],
    });
    for (const section of sections) {
      out.push({
        id: `section:${page.id}:${section.id}`,
        pageId: page.id,
        kind: 'section',
        label: section.label,
        keywords: section.keywords,
        anchor: { section: section.id },
      });
    }
    for (const spec of specs) {
      if (spec.page !== page.id || spec.noControl === true) continue;
      out.push({
        id: `setting:${spec.key}`,
        pageId: page.id,
        kind: 'setting',
        label: spec.label,
        description: userFacingHelp(spec.help),
        ...(spec.section !== undefined && sectionLabel.has(spec.section)
          ? { section: sectionLabel.get(spec.section) }
          : {}),
        keywords: spec.aliases,
        anchor: { key: spec.key, ...(spec.section === undefined ? {} : { section: spec.section }) },
      });
    }
  }
  return out;
}
