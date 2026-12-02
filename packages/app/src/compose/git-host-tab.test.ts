import { describe, expect, it } from 'vitest';

import { FORGE_HOST_VIEWS } from '@midnite/studio-feature-forge-host/renderer';

import { GIT_HOST_TABS, gitHostTabFor } from './git-host-tab';

describe('git-host tabs', () => {
  it('spells the same ids as forge-host', () => {
    expect(GIT_HOST_TABS).toEqual(FORGE_HOST_VIEWS);
  });

  it('maps a deep link view to its tab; runners land on Host, where their row is', () => {
    expect(gitHostTabFor('git-mirrors')).toBe('git-mirrors');
    expect(gitHostTabFor('git-host')).toBe('git-host');
    expect(gitHostTabFor('git-runners')).toBe('git-host');
    expect(gitHostTabFor(null)).toBe('git-host');
  });
});
