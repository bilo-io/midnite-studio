import { CHANNELS, defineFeatureManifest } from '@midnite/studio-shared';

/**
 * The forge-host feature (Phase 119): Midnite Git's engine and host views. Theme A landed the mirror and
 * backup half (`main/`), Theme B the Forgejo supervisor (`main/container/`) and Theme D local CI (`main/act/`);
 * Theme C adds the `forgeHost` channel (dashboard status and the mirror picker) and the renderer half the git
 * app mounts. Its views are not Studio rail views yet, so `views` stays empty. Imports
 * `@midnite/studio-shared` and nothing else.
 */
export const forgeHostManifest = defineFeatureManifest({
  feature: 'forge',
  owner: 'git',
  views: [],
  settingsPages: [],
  ipc: [CHANNELS.forgeHost],
  events: [],
  mcpTools: [],
});

export type ForgeHostManifest = typeof forgeHostManifest;
