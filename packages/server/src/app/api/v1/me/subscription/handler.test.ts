import type { SubscriptionSummary } from '@midnite/studio-shared/account';
import { describe, expect, it, vi } from 'vitest';

import type { SessionUser } from '../../../../../auth/session';
import { makeAuthz, type Membership } from '../../../../../lib/authz';
import { makeSubscriptionHandler } from './handler';

const TENANT = '00000000-0000-4000-8000-0000000000aa';
const SUB: SubscriptionSummary = {
  planId: 'pro',
  status: 'active',
  statusReason: null,
  startDate: '2026-12-01T00:00:00.000Z',
  endDate: '2027-01-01T00:00:00.000Z',
  cancelAtPeriodEnd: true,
};

function handler(caller: Partial<SessionUser> | null, members: Membership[] = [{ tenantId: TENANT, userId: 'u1', role: 'viewer' }]) {
  const readSubscription = vi.fn(async () => SUB);
  const authz = makeAuthz({
    resolveSession: async () => (caller ? ({ userId: 'u1', email: 'u1@example.test', defaultTenantId: TENANT, ...caller } as SessionUser) : null),
    findMembership: async (tenantId, userId) => members.find((m) => m.tenantId === tenantId && m.userId === userId) ?? null,
  });
  return { readSubscription, get: makeSubscriptionHandler({ authz, readSubscription }) };
}

const get = (h: ReturnType<typeof handler>) => h.get(new Request('https://a.test/api/v1/me/subscription'), undefined);

describe('GET /api/v1/me/subscription (Phase 156 D)', () => {
  it("answers the default tenant's subscription to any member, uncached", async () => {
    const h = handler({});
    const response = await get(h);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ ok: true, data: SUB });
    expect(h.readSubscription).toHaveBeenCalledWith(TENANT);
  });

  it('is 401 signed out and 403 for a non-member', async () => {
    expect((await get(handler(null))).status).toBe(401);
    const outsider = handler({}, []);
    expect((await get(outsider)).status).toBe(403);
    expect(outsider.readSubscription).not.toHaveBeenCalled();
  });

  it('answers null with no default tenant', async () => {
    const h = handler({ defaultTenantId: null });
    expect(await (await get(h)).json()).toEqual({ ok: true, data: null });
  });
});
