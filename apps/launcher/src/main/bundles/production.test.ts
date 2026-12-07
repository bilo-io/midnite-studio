import { describe, expect, it } from 'vitest';

import { appById } from '../../common/catalog';

import { stubPathFor } from './layout';
import { identityForApp } from './production';

const roots = { installRoot: '/tmp/bundles', stubRoot: '/Applications' };

describe('identityForApp', () => {
  it('keeps a renamed app on the stub it shipped under, so an installed copy is still found', () => {
    expect(appById('vanguard').name).toBe('Guardian');
    const identity = identityForApp('vanguard')!;
    expect(identity.displayName).toBe('Midnite Vanguard');
    expect(identity.bundleId).toBe('io.bilo.midnite-vanguard');
    expect(stubPathFor(roots, identity)).toBe('/Applications/Midnite Vanguard.app');
  });

  it('installs GameDev under its own stub, and still knows the old Midnite Gamer one', () => {
    const next = identityForApp('gamedev')!;
    expect(next.bundleId).toBe('io.bilo.midnite-gamedev');
    expect(stubPathFor(roots, next)).toBe('/Applications/Midnite GameDev.app');
    const old = identityForApp('gamer')!;
    expect(old.bundleId).toBe('io.bilo.midnite-gamer');
    expect(stubPathFor(roots, old)).toBe('/Applications/Midnite Gamer.app');
  });

  it('names a stub after the app when it was never renamed', () => {
    expect(identityForApp('agents')?.displayName).toBe('Midnite Agents');
    expect(identityForApp('studio')).toBeNull();
  });
});
