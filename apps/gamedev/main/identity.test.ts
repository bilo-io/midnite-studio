// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { runtimeDataDirectory } from '@midnite/studio-runtime';

import { gamedevUserData, isSmoke, SMOKE_ENV } from './identity';

describe('GameDev identity', () => {
  it('keeps userData under the runtime data directory', () => {
    expect(gamedevUserData('/data')).toBe(`${runtimeDataDirectory('/data')}/apps/gamedev`);
  });
  it('lets a throwaway run override it, and ignores an empty override', () => {
    expect(gamedevUserData('/data', '/tmp/x')).toBe('/tmp/x');
    expect(gamedevUserData('/data', '')).toContain('Midnite Runtime');
  });
  it('treats only MIDNITE_GAMEDEV_SMOKE=1 as a smoke run', () => {
    expect(isSmoke({ [SMOKE_ENV]: '1' })).toBe(true);
    expect(isSmoke({ [SMOKE_ENV]: 'true' })).toBe(false);
    expect(isSmoke({})).toBe(false);
  });
});
