import { CHANNELS, defineFeatureManifest } from '@midnite/studio-shared';

/**
 * The prompts feature — the Prompt & Context Lab's storage (Phase 110 Theme A).
 *
 * Templates live in a repository's `.midnite/prompts/<id>.json` (shared through the repo) and in the
 * app-wide user library. Main owns both directories; the renderer reaches them only through the
 * three `prompts.*` channels. No view yet: Theme D adds the `prompts` rail view, and with it a
 * feature toggle (until then the package is always-on, `ALWAYS_ON_FEATURE_PACKAGES`).
 *
 * Imports `@midnite/studio-shared` and nothing else — the main-process composer reads this file too.
 */
export const promptsManifest = defineFeatureManifest({
  feature: 'prompts',
  owner: 'agents',
  views: [],
  settingsPages: [],
  ipc: [CHANNELS.promptsList, CHANNELS.promptsSave, CHANNELS.promptsDelete, CHANNELS.promptsHistory],
  events: [],
  mcpTools: [],
});

export type PromptsManifest = typeof promptsManifest;
