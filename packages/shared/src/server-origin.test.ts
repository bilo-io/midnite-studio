import { describe, expect, it } from 'vitest';

import { MIDNITE_SERVER_HOST, MIDNITE_SERVER_ORIGIN, resolveLauncherServerOrigin, resolveServerOrigin } from './server-origin';
import { findEgressEntry } from './egress';

describe('resolveServerOrigin', () => {
  it('defaults to the production origin', () => {
    expect(resolveServerOrigin(undefined)).toBe(MIDNITE_SERVER_ORIGIN);
    expect(resolveServerOrigin('  ')).toBe(MIDNITE_SERVER_ORIGIN);
  });

  it('takes an https origin or a loopback http one, origin only', () => {
    expect(resolveServerOrigin('https://preview.example.test/some/path?x=1')).toBe('https://preview.example.test');
    expect(resolveServerOrigin('http://127.0.0.1:4100')).toBe('http://127.0.0.1:4100');
    expect(resolveServerOrigin('http://localhost:4100/')).toBe('http://localhost:4100');
  });

  it('refuses plain http to a remote host and garbage', () => {
    expect(resolveServerOrigin('http://evil.example.test')).toBe(MIDNITE_SERVER_ORIGIN);
    expect(resolveServerOrigin('file:///etc/passwd')).toBe(MIDNITE_SERVER_ORIGIN);
    expect(resolveServerOrigin('not a url')).toBe(MIDNITE_SERVER_ORIGIN);
  });

  it('is registered in the egress list for the account owner', () => {
    expect(findEgressEntry(`${MIDNITE_SERVER_ORIGIN}/api/v1/me`, 'account')).toMatchObject({ host: MIDNITE_SERVER_HOST, owner: 'account' });
  });
});

describe('resolveLauncherServerOrigin', () => {
  it('honours only the production host or loopback', () => {
    expect(resolveLauncherServerOrigin('https://preview.example.test')).toBe(MIDNITE_SERVER_ORIGIN);
    expect(resolveLauncherServerOrigin('http://127.0.0.1:4100')).toBe('http://127.0.0.1:4100');
    expect(resolveLauncherServerOrigin(undefined)).toBe(MIDNITE_SERVER_ORIGIN);
  });
});
