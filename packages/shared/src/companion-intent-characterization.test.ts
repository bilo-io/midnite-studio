import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { companionSettingsVocabulary, parseIntent, type CompanionVocabulary } from './companion';
import { pageOnlyVocabularyRows, SETTING_SPECS, settingVocabularyRows } from './settings';

/**
 * Phase 114 Theme D — a characterization of the grammar as it stood before the
 * registry-wide `setting` arm. Every phrase the companion's tests already say
 * (harvested from them once, kept in the fixture) must parse to exactly the
 * intent it did, with no vocabulary and with a representative one.
 *
 * `MSTUDIO_RECORD_INTENTS=1` rewrites the fixture; only do that on purpose.
 */

const FIXTURE = join(__dirname, '__fixtures__', 'companion-intent-characterization.json');

/** The representative vocabulary — the setting-intent suite's own, with the companion's settings, a profile and a custom agent. */
const CHARACTERIZATION_VOCABULARY: CompanionVocabulary = {
  views: [
    { id: 'graph', label: 'Commit Graph', keywords: 'git history commits branches log' },
    { id: 'chats', label: 'Chats', keywords: 'chats chat conversation talk ask assistant prompt thread' },
    { id: 'tasks', label: 'Tasks', keywords: 'tasks issues bugs tracker board' },
    { id: 'settings', label: 'Settings', keywords: 'settings preferences options config' },
  ],
  settingsPages: [
    { id: 'companion', label: 'Companion' },
    { id: 'gitSafety', label: 'Git Safety' },
    { id: 'terminal', label: 'Terminal' },
  ],
  commands: [
    { id: 'sync.push', label: 'Push', group: 'sync', access: 'confirm' },
    { id: 'sync.fetch', label: 'Fetch', group: 'sync', access: 'direct' },
    { id: 'terminal.toggle', label: 'Toggle Terminal', group: 'terminal', access: 'direct' },
  ],
  skills: [{ id: 'execAdhoc', label: 'Adhoc Task', hint: 'Build a one-off task.' }],
  repos: ['bilo-mono', 'graph'],
  settings: companionSettingsVocabulary(),
  profiles: ['Narrator'],
  customAgents: [{ id: 'reviewer', name: 'Reviewer' }],
};

type Recorded = { phrases: Record<string, { bare: unknown; vocabulary: unknown }> };

const recorded = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Recorded;

/** Settings-free and registry-free parses: the two conditions the fixture was recorded under. */
const parseBoth = (phrase: string) => ({
  bare: parseIntent(phrase),
  vocabulary: parseIntent(phrase, CHARACTERIZATION_VOCABULARY),
});

describe('parseIntent characterization (Phase 114 Theme D)', () => {
  if (process.env.MSTUDIO_RECORD_INTENTS === '1') {
    it('records the fixture', () => {
      const phrases: Recorded['phrases'] = {};
      for (const phrase of Object.keys(recorded.phrases)) phrases[phrase] = JSON.parse(JSON.stringify(parseBoth(phrase)));
      writeFileSync(FIXTURE, `${JSON.stringify({ phrases }, null, 1)}\n`);
    });
    return;
  }

  it('covers the harvested phrases', () => {
    expect(Object.keys(recorded.phrases).length).toBeGreaterThan(300);
  });

  it.each(Object.keys(recorded.phrases))('%s parses as it did', (phrase) => {
    expect(JSON.parse(JSON.stringify(parseBoth(phrase)))).toEqual(recorded.phrases[phrase]);
  });

  // The registry-wide vocabulary (every non-never spec, and the never ones by name) must not
  // change a single phrase either: the new arm only answers lines the old grammar passed on.
  const registryVocabulary: CompanionVocabulary = {
    ...CHARACTERIZATION_VOCABULARY,
    settings: settingVocabularyRows(SETTING_SPECS),
    pageOnlySettings: pageOnlyVocabularyRows(SETTING_SPECS),
  };
  it.each(Object.keys(recorded.phrases))('%s parses as it did with the whole registry', (phrase) => {
    expect(JSON.parse(JSON.stringify(parseIntent(phrase, registryVocabulary)))).toEqual(recorded.phrases[phrase]?.vocabulary);
  });
});
