import { describe, expect, it } from 'vitest';

import { SETTING_SPECS, SETTINGS_PAGE_IDS } from '@midnite/studio-shared';

import { CHORDS_PAGE_ID, type SettingsPageKey } from './settings-pages';
import {
  buildSettingsSearchIndex,
  SETTINGS_PAGE_KEYWORDS,
  userFacingHelp,
} from './settings-search-index';
import { searchSettings } from './settings-search';

/**
 * The index is built from the registries, so it cannot drift from them — but a page could still be
 * findable by its title alone. These hold every page to having something more to search by.
 */
const allPages = [...SETTINGS_PAGE_IDS, CHORDS_PAGE_ID].map((id) => ({
  id: id as SettingsPageKey,
  label: id,
}));
const index = buildSettingsSearchIndex({ pages: allPages, specs: SETTING_SPECS });

describe('settings search index', () => {
  it('gives every page something beyond its title: keywords, sections or settings', () => {
    const bare = allPages
      .map((page) => page.id)
      .filter((id) => {
        const own = index.filter((entry) => entry.pageId === id);
        const pageEntry = own.find((entry) => entry.kind === 'page');
        return own.length <= 1 && (pageEntry?.keywords ?? []).length === 0;
      });
    expect(bare).toEqual([]);
  });

  it('has keywords for every page id, and only for page ids', () => {
    expect(Object.keys(SETTINGS_PAGE_KEYWORDS).sort()).toEqual(
      [...SETTINGS_PAGE_IDS, CHORDS_PAGE_ID].sort(),
    );
  });

  it('has unique entry ids', () => {
    const ids = index.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('points each setting at its control and section', () => {
    const spec = SETTING_SPECS.find(
      (s) => s.page !== null && s.section !== undefined && s.noControl !== true,
    );
    expect(spec).toBeDefined();
    const entry = index.find((e) => e.id === `setting:${spec?.key}`);
    expect(entry?.anchor).toEqual({ key: spec?.key, section: spec?.section });
  });

  it('skips specs on pages it was not given, and controls-less specs', () => {
    const only = buildSettingsSearchIndex({
      pages: [{ id: 'terminal', label: 'Terminal' }],
      specs: SETTING_SPECS,
    });
    expect(only.every((e) => e.pageId === 'terminal')).toBe(true);
    expect(only.some((e) => e.kind === 'setting')).toBe(true);
    const ghosts = SETTING_SPECS.filter((s) => s.noControl === true).map((s) => `setting:${s.key}`);
    expect(index.filter((e) => ghosts.includes(e.id))).toEqual([]);
  });

  it('answers the synonyms people actually type', () => {
    const pages = [
      { id: 'appearance' as const, label: 'Appearance' },
      { id: CHORDS_PAGE_ID as SettingsPageKey, label: 'Keyboard shortcuts' },
      { id: 'terminal' as const, label: 'Terminal' },
    ];
    const small = buildSettingsSearchIndex({ pages, specs: SETTING_SPECS });
    expect(searchSettings(small, 'dark')[0]?.pageId).toBe('appearance');
    expect(searchSettings(small, 'shortcut')[0]?.pageId).toBe(CHORDS_PAGE_ID);
    expect(searchSettings(small, 'shell')[0]?.pageId).toBe('terminal');
  });

  it('drops contributor provenance from help text, so "theme" does not find "(Phase 84 Theme B)"', () => {
    expect(userFacingHelp('Runs in main (Phase 84 Theme B). Paused when idle (Decision 9).')).toBe(
      'Runs in main. Paused when idle.',
    );
    expect(index.some((e) => /\(Phase\b/.test(e.description ?? ''))).toBe(false);
  });
});
