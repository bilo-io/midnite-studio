import { CHANNELS, defineFeatureManifest } from '@midnite/studio-shared';

/**
 * The prompts feature — the Prompt & Context Lab (Phase 110).
 *
 * Templates live in a repository's `.midnite/prompts/<id>.json` (shared through the repo) and in the
 * app-wide user library. Main owns both directories; the renderer reaches them only through the
 * `prompts.*` channels. Theme D's `prompts` rail view (the Prompt Lab) authors them, and the feature
 * toggle of the same name switches it off.
 *
 * Imports `@midnite/studio-shared` and nothing else — the main-process composer reads this file too.
 */
export const promptsManifest = defineFeatureManifest({
  feature: 'prompts',
  owner: 'agents',
  views: [
    {
      id: 'prompts',
      // Global: the user library needs no repository; repo templates and context tokens wait for one.
      global: true,
      rail: {
        group: 'agent',
        label: 'Prompt Lab',
        description: 'Author prompt templates and preview them with live values and repo context',
      },
    },
  ],
  settingsPages: [],
  ipc: [CHANNELS.promptsList, CHANNELS.promptsSave, CHANNELS.promptsDelete, CHANNELS.promptsHistory],
  events: [],
  mcpTools: [],
});

export type PromptsManifest = typeof promptsManifest;
