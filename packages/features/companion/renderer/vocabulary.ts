import {
  COMMANDS,
  COMPANION_COMMAND_IDS,
  companionSettingsVocabulary,
  pageOnlyVocabularyRows,
  settingVocabularyRows,
  type CompanionCommandId,
  type SettingsPageId,
  type CompanionVocabulary,
  type RepoDescriptor,
} from '@midnite/studio-shared';

import { AGENT_COMMANDS } from '@midnite/studio-frame';
import { VIEW_IDS } from '@midnite/studio-shared';

import { getCompanionHost } from './host';
import { useUiStore } from './ext';

const COMPANION_COMMAND_ID_SET = new Set<string>(COMPANION_COMMAND_IDS);

function isCompanionSkill(id: string): id is CompanionCommandId {
  return COMPANION_COMMAND_ID_SET.has(id);
}

/**
 * Everything the companion may name, from the same tables the palette
 * already renders (Finding 2, Decision 2) — never a hand-maintained second
 * list. Pure, and cheap enough that memoising on the repo list identity
 * (below) is about not reallocating the other four arrays every render
 * rather than about real cost.
 */
export function buildVocabulary(repos: readonly RepoDescriptor[]): CompanionVocabulary {
  return {
    views: VIEW_IDS.map((id) => ({
      id,
      label: getCompanionHost().catalog.viewLabels[id],
      keywords: getCompanionHost().catalog.viewKeywords[id],
    })),
    settingsPages: getCompanionHost().catalog.settingsPages.map((page) => ({ id: page.id, label: page.label })),
    commands: COMMANDS.map((cmd) => ({ cmd, access: getCompanionHost().catalog.commandAccess[cmd.id] }))
      .filter(
        (row): row is { cmd: (typeof COMMANDS)[number]; access: 'direct' | 'confirm' } =>
          row.access === 'direct' || row.access === 'confirm',
      )
      .map(({ cmd, access }) => ({ id: cmd.id, label: cmd.label, group: cmd.group, access })),
    skills: AGENT_COMMANDS.filter((agent): agent is typeof agent & { id: CompanionCommandId } =>
      isCompanionSkill(agent.id),
    ).map((agent) => ({ id: agent.id, label: agent.label, hint: agent.hint })),
    repos: repos.map((repo) => repo.name),
    // Phase 109 Theme C — derived from the shared spec table, like every row above. Phase 114 Theme D:
    // from the whole live registry when the host has the app's setter to apply them with.
    ...registrySettings(),
  };
}

/** The settings rows: the whole registry over a host setter, else the companion's own as before. */
function registrySettings(): Pick<CompanionVocabulary, 'settings' | 'pageOnlySettings'> {
  const settings = getCompanionHost().settings;
  if (settings === undefined) return { settings: companionSettingsVocabulary() };
  const specs = settings.specs();
  return { settings: settingVocabularyRows(specs), pageOnlySettings: pageOnlyVocabularyRows(specs) };
}

/** The settings page on screen, or `null` when Settings is not the active view (Phase 114 Theme D). */
export function settingsPageOnScreen(): SettingsPageId | null {
  try {
    const ui = getCompanionHost().ui.getState();
    return ui.activeView === 'settings' ? ui.settingsPage : null;
  } catch {
    return null;
  }
}

/** `vocabulary` with the settings page on screen, read at the moment of asking — the route prompt lists its rows first. */
export function withSettingsPageOnScreen(vocabulary: CompanionVocabulary): CompanionVocabulary {
  const page = settingsPageOnScreen();
  if (page === null) {
    if (vocabulary.settingsPageOnScreen === undefined) return vocabulary;
    const { settingsPageOnScreen: _dropped, ...rest } = vocabulary;
    return rest;
  }
  return { ...vocabulary, settingsPageOnScreen: page };
}

let cache: { reposKey: readonly RepoDescriptor[]; vocabulary: CompanionVocabulary } | null = null;

/**
 * `buildVocabulary`, memoised on the repo list's identity — `runtime.ts`
 * calls this once per flow beside `refreshRoster()`, and a fresh array of
 * the same repos (a re-render, not a real roster change) should not rebuild
 * four arrays for nothing.
 */
export function vocabularyFor(repos: readonly RepoDescriptor[]): CompanionVocabulary {
  if (cache && cache.reposKey === repos) return cache.vocabulary;
  const vocabulary = buildVocabulary(repos);
  cache = { reposKey: repos, vocabulary };
  return vocabulary;
}

/**
 * `vocabulary` with the saved persona profiles' names on it (Phase 109 Theme
 * G), read from the store at the moment of asking. Kept off
 * {@link vocabularyFor}'s cache, which is keyed by the repo list and would
 * otherwise go on answering with the names from before the last save.
 */
export function withCompanionProfiles(vocabulary: CompanionVocabulary): CompanionVocabulary {
  const profiles = useUiStore.getState().companionProfiles.map((profile) => profile.name);
  return { ...vocabulary, profiles };
}
