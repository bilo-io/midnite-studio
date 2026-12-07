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

  it('names a stub after the app when it was never renamed', () => {
    expect(identityForApp('agents')?.displayName).toBe('Midnite Agents');
    expect(identityForApp('studio')).toBeNull();
  });
});
