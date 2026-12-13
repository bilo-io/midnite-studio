import { ANONYMOUS_ENTITLEMENTS, type Entitlements } from '@midnite/studio-shared';
import { afterEach, describe, expect, it } from 'vitest';

import { startEntitlementsSync, useEntitlementsStore } from './entitlements-store';

const PRO: Entitlements = {
  planId: 'pro',
  status: 'active',
  anonymous: false,
  features: ['pro'],
  validUntil: '2026-12-19T00:00:00.000Z',
  fetchedAt: '2026-12-12T00:00:00.000Z',
};

let stop: () => void = () => undefined;
afterEach(() => {
  stop();
  useEntitlementsStore.setState({ entitlements: { ...ANONYMOUS_ENTITLEMENTS, features: [] }, loaded: false });
});

describe('entitlements store', () => {
  it('a push that lands before main’s first answer wins', async () => {
    let push: (e: Entitlements) => void = () => undefined;
    let answer: (value: { ok: true; value: Entitlements }) => void = () => undefined;
    stop = startEntitlementsSync({
      get: () => new Promise((resolve) => (answer = resolve)),
      onChanged: (listener) => {
        push = listener;
        return () => undefined;
      },
    });
    push({ ...PRO, planId: 'team' });
    answer({ ok: true, value: PRO });
    await Promise.resolve();
    await Promise.resolve();
    expect(useEntitlementsStore.getState().entitlements.planId).toBe('team');
  });

  it('is anonymous with no bridge', () => {
    stop = startEntitlementsSync(undefined);
    expect(useEntitlementsStore.getState()).toMatchObject({ entitlements: { anonymous: true, planId: 'free' }, loaded: false });
  });

  it('takes main’s answer, then each push', async () => {
    let push: (e: Entitlements) => void = () => undefined;
    stop = startEntitlementsSync({
      get: async () => ({ ok: true, value: PRO }),
      onChanged: (listener) => {
        push = listener;
        return () => undefined;
      },
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(useEntitlementsStore.getState()).toMatchObject({ entitlements: PRO, loaded: true });
    push({ ...PRO, planId: 'team', features: ['pro', 'team'] });
    expect(useEntitlementsStore.getState().entitlements.planId).toBe('team');
  });
});
