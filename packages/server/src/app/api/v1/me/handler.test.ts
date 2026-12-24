import type { AccountSummary } from '@midnite/studio-shared/account';
import { AccountSummarySchema, ApiResultSchema } from '@midnite/studio-shared/account';
import { describe, expect, it, vi } from 'vitest';

import type { SessionUser } from '../../../../auth/session';
import { makeDeleteMeHandler, makeGetMeHandler } from './handler';

const ACCOUNT: AccountSummary = {
  userId: 'u1',
  email: 'ada@example.test',
  name: 'Ada',
  tenantId: '00000000-0000-4000-8000-000000000001',
  tenantName: "Ada's workspace",
  role: 'admin',
  isPlatformAdmin: false,
};
const NOW = new Date('2026-12-12T10:00:00Z');
const USER = { userId: 'u1', email: 'ada@example.test', sessionToken: 't', sessionCreatedAt: new Date(NOW.getTime() - 60_000) } as SessionUser;
const now = () => NOW;
const req = (method = 'GET') => new Request('https://a.test/api/v1/me', { method });

describe('GET /api/v1/me', () => {
  it('answers the AccountSummary envelope', async () => {
    const handler = makeGetMeHandler({ resolveSession: async () => USER, loadSummary: async () => ACCOUNT });
    const body = await (await handler(req(), undefined)).json();
    expect(ApiResultSchema(AccountSummarySchema).parse(body)).toEqual({ ok: true, data: ACCOUNT });
  });

  it('is 401 signed out', async () => {
    const handler = makeGetMeHandler({ resolveSession: async () => null, loadSummary: async () => ACCOUNT });
    expect((await handler(req(), undefined)).status).toBe(401);
  });
});

describe('DELETE /api/v1/me', () => {
  it('cancels billing before deleting the account', async () => {
    const order: string[] = [];
    const handler = makeDeleteMeHandler({
      resolveSession: async () => USER,
      personalTenantIds: async () => ['t1'],
      cancelBilling: vi.fn(async (ids) => void order.push(`cancel:${ids.join()}`)),
      soleAdminTeamIds: async () => [],
      deleteAccount: vi.fn(async (userId, email, ids) => void order.push(`delete:${userId}:${email}:${ids.join()}`)),
      now,
    });
    const response = await handler(req('DELETE'), undefined);
    expect(await response.json()).toEqual({ ok: true, data: null });
    expect(order).toEqual(['cancel:t1', 'delete:u1:ada@example.test:t1']);
  });

  it('is 401 signed out and deletes nothing', async () => {
    const deleteAccount = vi.fn(async () => {});
    const handler = makeDeleteMeHandler({ resolveSession: async () => null, personalTenantIds: async () => [], soleAdminTeamIds: async () => [], deleteAccount });
    expect((await handler(req('DELETE'), undefined)).status).toBe(401);
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it('wants a session from the last 15 minutes', async () => {
    const deleteAccount = vi.fn(async () => {});
    const stale = { ...USER, sessionCreatedAt: new Date(NOW.getTime() - 16 * 60_000) };
    const handler = makeDeleteMeHandler({ resolveSession: async () => stale, personalTenantIds: async () => [], soleAdminTeamIds: async () => [], deleteAccount, now });
    const response = await handler(req('DELETE'), undefined);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ ok: false, kind: 'forbidden' });
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it('refuses while the user is the only admin of a team', async () => {
    const deleteAccount = vi.fn(async () => {});
    const cancelBilling = vi.fn(async () => {});
    const handler = makeDeleteMeHandler({ resolveSession: async () => USER, personalTenantIds: async () => ['t1'], soleAdminTeamIds: async () => ['team-1'], cancelBilling, deleteAccount, now });
    expect((await handler(req('DELETE'), undefined)).status).toBe(409);
    expect(cancelBilling).not.toHaveBeenCalled();
    expect(deleteAccount).not.toHaveBeenCalled();
  });
});
