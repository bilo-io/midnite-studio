import { describe, expect, it } from 'vitest';

import pkg from '../../package.json';
import { serverVersion } from './version';

describe('serverVersion', () => {
  it('is the package version off Vercel', () => {
    expect(serverVersion({})).toBe(pkg.version);
  });

  it('appends the short commit on Vercel', () => {
    expect(serverVersion({ VERCEL_GIT_COMMIT_SHA: '1a2b3c4d5e6f' })).toBe(`${pkg.version}+1a2b3c4`);
  });
});
