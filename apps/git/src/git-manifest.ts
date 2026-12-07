import { FORGE_HOST_ACCENT, FORGE_HOST_VIEWS } from '@midnite/studio-feature-forge-host/renderer';

/** Midnite Git's app manifest — pure data. The launcher tile (Theme H) takes the same accent. */
export const GIT_APP = {
  id: 'git',
  name: 'Midnyte Git',
  tagline: 'Your repositories, mirrored and hosted on your own Mac',
  accent: FORGE_HOST_ACCENT,
  home: FORGE_HOST_VIEWS.host,
} as const;
