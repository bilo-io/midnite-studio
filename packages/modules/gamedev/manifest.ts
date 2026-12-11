import { defineModuleManifest } from '@midnite/studio-shared';

/**
 * The one "repository" GameDev's media is scoped to. The renderer's media store addresses everything by
 * `repoId`; GameDev has no repository list, so it has one id that main resolves to its own media root
 * (`<userData>/media`, holding `.midnite/media/<tab>/`). Both halves read it here so they cannot drift.
 */
export const GAMEDEV_REPO_ID = 'gamedev';

/**
 * The GameDev module (Phase 124 Theme E): the gamedev host's own features as a module, so every app is uniformly a
 * list of modules. Pure data both halves read: it imports `@midnite/studio-shared` and nothing else.
 */
export const gamedevManifest = defineModuleManifest({
  module: 'gamedev',
  label: 'GameDev',
  glyph: 'PiGameControllerFill',
  accent: '#10b981',
  features: ['media'],
  views: [
    { id: 'media', global: false },
    // The GameDev rail group: the tabs that left Media's strip.
    { id: 'assets', global: false },
    { id: 'environments', global: false },
    { id: 'game-engine', global: false },
  ],
});

export type GameDevManifest = typeof gamedevManifest;
