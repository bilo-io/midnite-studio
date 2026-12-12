import { describe, expect, it } from 'vitest';

import { s256, safeEqual, validLoopbackRedirect, verifierMatches } from './pkce';

describe('validLoopbackRedirect', () => {
  it('accepts exactly http://127.0.0.1:<port>/callback', () => {
    expect(validLoopbackRedirect('http://127.0.0.1:49152/callback')).toBe('http://127.0.0.1:49152/callback');
    expect(validLoopbackRedirect('http://127.0.0.1:1024/callback')).not.toBeNull();
    expect(validLoopbackRedirect('http://127.0.0.1:65535/callback')).not.toBeNull();
  });

  it.each([
    ['localhost', 'http://localhost:49152/callback'],
    ['https', 'https://127.0.0.1:49152/callback'],
    ['a non-/callback path', 'http://127.0.0.1:49152/other'],
    ['a trailing slash', 'http://127.0.0.1:49152/callback/'],
    ['a query', 'http://127.0.0.1:49152/callback?x=1'],
    ['a fragment', 'http://127.0.0.1:49152/callback#x'],
    ['userinfo', 'http://evil@127.0.0.1:49152/callback'],
    ['no port', 'http://127.0.0.1/callback'],
    ['a privileged port', 'http://127.0.0.1:80/callback'],
    ['port 1023', 'http://127.0.0.1:1023/callback'],
    ['port 65536', 'http://127.0.0.1:65536/callback'],
    ['a leading-zero port', 'http://127.0.0.1:01024/callback'],
    ['IPv6 loopback', 'http://[::1]:49152/callback'],
    ['another host', 'http://127.0.0.1.evil.com:49152/callback'],
    ['empty', ''],
  ])('rejects %s', (_label, uri) => {
    expect(validLoopbackRedirect(uri)).toBeNull();
  });
});

describe('S256', () => {
  it('matches RFC 7636 appendix B', () => {
    expect(s256('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('verifies the right verifier and refuses a wrong or malformed one', () => {
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    const challenge = s256(verifier);
    expect(verifierMatches(verifier, challenge)).toBe(true);
    expect(verifierMatches(`${verifier}x`, challenge)).toBe(false);
    expect(verifierMatches('short', s256('short'))).toBe(false);
  });

  it('safeEqual compares by value', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});
