import { describe, expect, it } from 'vitest';

import { CHANNELS, FEATURE_PLACEMENT, FEATURE_SETTINGS_PAGES, FEATURE_VIEWS, featurePackagePlacement } from '@midnite/studio-shared';

import { forgeHostManifest } from './manifest';
import { forgeHostMain } from './main/host-main';

describe('forge-host manifest', () => {
  it('is placed with the git app, and contributes the git-host rail view Studio shows too', () => {
    expect(featurePackagePlacement('forge-host')).toBe('git');
    expect(FEATURE_PLACEMENT['git-host']).toBe('git');
    expect(forgeHostManifest.owner).toBe('git');
    expect(forgeHostManifest.views.map((v) => v.id)).toEqual([...FEATURE_VIEWS['git-host']]);
    expect(forgeHostManifest.settingsPages).toEqual([...FEATURE_SETTINGS_PAGES['git-host']]);
  });

  it('lists exactly the channels the main half registers', () => {
    expect([...forgeHostManifest.ipc]).toEqual([CHANNELS.forgeHost]);
    expect([...forgeHostMain.channels]).toEqual([...forgeHostManifest.ipc]);
  });
});
