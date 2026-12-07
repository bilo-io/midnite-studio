import { CHANNELS, defineFeatureManifest } from '@midnite/studio-shared';

/**
 * The forge-host feature (Phase 119): Midnite Git's engine and host views. Theme A landed the mirror and
 * backup half (`main/`), Theme B the Forgejo supervisor (`main/container/`) and Theme D local CI (`main/act/`);
 * Theme C adds the `forgeHost` channel (dashboard status and the mirror picker) and the renderer half the git
 * app mounts. Its placement folder is `git-host` (owned by the git app), and its one Studio rail view,
 * `git-host`, is the same pane the git app shows (dashboard and mirrors as tabs inside it). Imports
 * `@midnite/studio-shared` and nothing else.
 */
export const forgeHostManifest = defineFeatureManifest({
  feature: 'git-host',
  owner: 'git',
  views: [
    {
      id: 'git-host',
      global: true,
      rail: { group: 'git', label: 'Midnyte Git', description: 'Mirrors of your repos, and the local forge, runners and storage behind them' },
    },
  ],
  settingsPages: ['midniteGit'],
  ipc: [CHANNELS.forgeHost],
  events: [],
  mcpTools: [],
});

export type ForgeHostManifest = typeof forgeHostManifest;
