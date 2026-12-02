import { describe, expect, it } from 'vitest';

import { CHANNELS, FEATURE_PLACEMENT, FEATURE_VIEWS, placementOwners } from '@midnite/studio-shared';

import { promptsManifest } from './manifest';

describe('prompts manifest', () => {
  it('owns what the placement map says it owns', () => {
    expect(placementOwners(FEATURE_PLACEMENT[promptsManifest.feature])[0]).toBe(promptsManifest.owner);
  });

  it('owns the Prompt Lab view, registered for it in shared', () => {
    expect(promptsManifest.views.map((v) => v.id)).toEqual([...FEATURE_VIEWS.prompts]);
  });

  it('names only real prompts channels', () => {
    const known = new Set<string>(Object.values(CHANNELS));
    for (const channel of promptsManifest.ipc) {
      expect(known.has(channel), channel).toBe(true);
      expect(/^mstudio:prompts:/.test(channel), channel).toBe(true);
    }
  });
});
