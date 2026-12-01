// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { runtimeDataDirectory } from '@midnite/studio-runtime';

import { gitUserData, isSmoke, SMOKE_ENV } from './identity';

describe('Midnite Git identity', () => {
  it('keeps userData under the runtime data directory', () => {
    expect(gitUserData('/data')).toBe(`${runtimeDataDirectory('/data')}/apps/git`);
  });
  it('lets a throwaway run override it, and ignores an empty override', () => {
    expect(gitUserData('/data', '/tmp/x')).toBe('/tmp/x');
    expect(gitUserData('/data', '')).toContain('Midnite Runtime');
  });
  it('treats only MIDNITE_GIT_SMOKE=1 as a smoke run', () => {
    expect(isSmoke({ [SMOKE_ENV]: '1' })).toBe(true);
    expect(isSmoke({ [SMOKE_ENV]: 'true' })).toBe(false);
    expect(isSmoke({})).toBe(false);
  });
});
