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
const USER = { userId: 'u1', sessionToken: 't' } as SessionUser;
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
      deleteAccount: vi.fn(async (userId, ids) => void order.push(`delete:${userId}:${ids.join()}`)),
    });
    const response = await handler(req('DELETE'), undefined);
    expect(await response.json()).toEqual({ ok: true, data: null });
    expect(order).toEqual(['cancel:t1', 'delete:u1:t1']);
  });

  it('is 401 signed out and deletes nothing', async () => {
    const deleteAccount = vi.fn(async () => {});
    const handler = makeDeleteMeHandler({ resolveSession: async () => null, personalTenantIds: async () => [], deleteAccount });
    expect((await handler(req('DELETE'), undefined)).status).toBe(401);
    expect(deleteAccount).not.toHaveBeenCalled();
  });
});
