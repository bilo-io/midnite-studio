import { describe, expect, it } from 'vitest';

import { CHANNELS, featurePackagePlacement } from '@midnite/studio-shared';

import { forgeHostManifest } from './manifest';
import { forgeHostMain } from './main/host-main';

describe('forge-host manifest', () => {
  it('is placed with the git app, and contributes no Studio rail view yet', () => {
    expect(featurePackagePlacement('forge-host')).toBe('git');
    expect(forgeHostManifest.owner).toBe('git');
    expect(forgeHostManifest.views).toEqual([]);
  });

  it('lists exactly the channels the main half registers', () => {
    expect([...forgeHostManifest.ipc]).toEqual([CHANNELS.forgeHost]);
    expect([...forgeHostMain.channels]).toEqual([...forgeHostManifest.ipc]);
  });
});
