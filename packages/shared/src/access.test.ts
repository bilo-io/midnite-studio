import { describe, expect, it } from 'vitest';

import { ANONYMOUS_ENTITLEMENTS, type PlanId, type SubscriptionStatus } from './account';
import { TIER_RANK, resolveAccess, type AccessEntitlements, type AccessResult } from './access';
import { defaultRemoteConfig, type RemoteConfig } from './remote-config';

function makeConfig(flags: RemoteConfig['flags']): Pick<RemoteConfig, 'flags'> {
  return {
    flags: {
      ...defaultRemoteConfig().flags,
      ...flags,
    },
  };
}

describe('TIER_RANK', () => {
  it('orders free < pro < team', () => {
    expect(TIER_RANK).toEqual({ free: 0, pro: 1, team: 2 });
    expect(TIER_RANK.free).toBeLessThan(TIER_RANK.pro);
    expect(TIER_RANK.pro).toBeLessThan(TIER_RANK.team);
  });
});

describe('resolveAccess', () => {
  it('fails open for unknown flag keys even when signed out', () => {
    const config = makeConfig({});
    expect(resolveAccess('feature:unknown.future', config, ANONYMOUS_ENTITLEMENTS)).toEqual({ state: 'open' });
    // Prototype keys also fail open rather than reading Object.prototype.
    expect(resolveAccess('toString', config, ANONYMOUS_ENTITLEMENTS)).toEqual({ state: 'open' });
  });

  it('returns hidden when enabled is false regardless of plan or status', () => {
    const config = makeConfig({
      'module:capture': { enabled: false, minTier: 'free' },
      'feature:councils.pro': { enabled: false, minTier: 'pro' },
    });
    expect(resolveAccess('module:capture', config, { planId: 'team', status: 'active' })).toEqual({ state: 'hidden' });
    expect(resolveAccess('feature:councils.pro', config, { planId: 'team', status: 'active' })).toEqual({
      state: 'hidden',
    });
    expect(resolveAccess('module:capture', config, ANONYMOUS_ENTITLEMENTS)).toEqual({ state: 'hidden' });
  });

  const table: Array<{
    minTier: PlanId;
    planId: PlanId;
    status: SubscriptionStatus;
    expected: AccessResult;
  }> = [
    // minTier: free -> always open when enabled
    { minTier: 'free', planId: 'free', status: 'inactive', expected: { state: 'open' } },
    { minTier: 'free', planId: 'free', status: 'canceled', expected: { state: 'open' } },
    { minTier: 'free', planId: 'free', status: 'past_due', expected: { state: 'open' } },
    { minTier: 'free', planId: 'free', status: 'active', expected: { state: 'open' } },
    { minTier: 'free', planId: 'pro', status: 'active', expected: { state: 'open' } },

    // minTier: pro -> requires pro|team with active|trialing
    { minTier: 'pro', planId: 'free', status: 'inactive', expected: { state: 'locked', minTier: 'pro' } },
    { minTier: 'pro', planId: 'free', status: 'active', expected: { state: 'locked', minTier: 'pro' } },
    { minTier: 'pro', planId: 'free', status: 'trialing', expected: { state: 'locked', minTier: 'pro' } },
    { minTier: 'pro', planId: 'pro', status: 'active', expected: { state: 'open' } },
    { minTier: 'pro', planId: 'pro', status: 'trialing', expected: { state: 'open' } },
    { minTier: 'pro', planId: 'pro', status: 'past_due', expected: { state: 'locked', minTier: 'pro' } },
    { minTier: 'pro', planId: 'pro', status: 'canceled', expected: { state: 'locked', minTier: 'pro' } },
    { minTier: 'pro', planId: 'pro', status: 'inactive', expected: { state: 'locked', minTier: 'pro' } },
    { minTier: 'pro', planId: 'team', status: 'active', expected: { state: 'open' } },
    { minTier: 'pro', planId: 'team', status: 'trialing', expected: { state: 'open' } },
    { minTier: 'pro', planId: 'team', status: 'canceled', expected: { state: 'locked', minTier: 'pro' } },

    // minTier: team -> requires team with active|trialing
    { minTier: 'team', planId: 'free', status: 'active', expected: { state: 'locked', minTier: 'team' } },
    { minTier: 'team', planId: 'pro', status: 'active', expected: { state: 'locked', minTier: 'team' } },
    { minTier: 'team', planId: 'pro', status: 'trialing', expected: { state: 'locked', minTier: 'team' } },
    { minTier: 'team', planId: 'team', status: 'active', expected: { state: 'open' } },
    { minTier: 'team', planId: 'team', status: 'trialing', expected: { state: 'open' } },
    { minTier: 'team', planId: 'team', status: 'past_due', expected: { state: 'locked', minTier: 'team' } },
    { minTier: 'team', planId: 'team', status: 'inactive', expected: { state: 'locked', minTier: 'team' } },
  ];

  it.each(table)(
    'minTier=$minTier planId=$planId status=$status -> $expected.state',
    ({ minTier, planId, status, expected }) => {
      const config = makeConfig({ 'feature:test': { enabled: true, minTier } });
      const entitlements: AccessEntitlements = { planId, status };
      expect(resolveAccess('feature:test', config, entitlements)).toEqual(expected);
    },
  );
});
