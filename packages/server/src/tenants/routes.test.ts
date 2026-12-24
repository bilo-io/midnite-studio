import { ApiResultSchema } from '@midnite/studio-shared/account';
import { InviteCreatedSchema, TenantListSchema, TenantMembersSchema } from '@midnite/studio-shared/tenants';
import { beforeEach, describe, expect, it } from 'vitest';

import { makeAcceptInviteHandler } from '../app/api/v1/invites/accept/handler';
import { makeSetDefaultTenantHandler } from '../app/api/v1/me/default-tenant/handler';
import { makeCreateTenantHandler, makeListTenantsHandler } from '../app/api/v1/tenants/handler';
import { makeUpdateTenantHandler } from '../app/api/v1/tenants/[id]/handler';
import { makeCreateInviteHandler } from '../app/api/v1/tenants/[id]/invites/handler';
import { makeListMembersHandler } from '../app/api/v1/tenants/[id]/members/handler';
import { makeRemoveMemberHandler, makeSetRoleHandler } from '../app/api/v1/tenants/[id]/members/[userId]/handler';
import type { SessionUser } from '../auth/session';
import { makeAuthz } from '../lib/authz';
import { createMemoryTenantStore, seedTenant, type MemoryTenantStore } from './memory-store';
import { AUDIT_ACTIONS } from './store';

// Route-level tests over the in-memory store: every 403 path, the invariants as
// the routes enforce them, invite expiry and email matching, and the audit trail.

const NOW = new Date('2026-12-12T10:00:00.000Z');
const ORIGIN = 'https://account.example.test';
const TEAM = '00000000-0000-4000-8000-00000000aaaa';
const PERSONAL = '00000000-0000-4000-8000-00000000bbbb';

let store: MemoryTenantStore;
let emails: Map<string, string>;

const deps = () => ({
  store,
  origin: () => ORIGIN,
  now: () => NOW,
  authz: makeAuthz({
    resolveSession: async (r) => {
      const id = r.headers.get('x-user');
      return id ? ({ userId: id, email: emails.get(id) ?? `${id}@example.test`, defaultTenantId: null } as SessionUser) : null;
    },
    findMembership: (t, u) => store.findMembership(t, u),
  }),
});

const req = (as: string | null, method = 'GET', body?: unknown) =>
  new Request('https://a.test/api/v1/x', {
    method,
    headers: { ...(as ? { 'x-user': as } : {}), 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const ctx = <P>(params: P) => ({ params: Promise.resolve(params) });
const json = async (r: Response) => ({ status: r.status, body: await r.json() });

beforeEach(() => {
  store = createMemoryTenantStore();
  emails = new Map();
  seedTenant(store, { id: TEAM, kind: 'team', seats: 4 }, [
    ['admin', 'admin'],
    ['editor', 'editor'],
    ['viewer', 'viewer'],
  ]);
  seedTenant(store, { id: PERSONAL, kind: 'personal' }, [['admin', 'admin']]);
});

describe('GET/POST /api/v1/tenants', () => {
  it('lists my tenants with my role', async () => {
    const { body } = await json(await makeListTenantsHandler(deps())(req('admin'), undefined));
    const list = ApiResultSchema(TenantListSchema).parse(body);
    expect(list.ok && list.data.map((t) => [t.id, t.role])).toEqual([
      [TEAM, 'admin'],
      [PERSONAL, 'admin'],
    ]);
  });

  it('is 401 signed out', async () => {
    expect((await makeListTenantsHandler(deps())(req(null), undefined)).status).toBe(401);
  });

  it('creates a team tenant with the caller as admin and logs it', async () => {
    const { status, body } = await json(await makeCreateTenantHandler(deps())(req('viewer', 'POST', { name: ' New team ' }), undefined));
    expect(status).toBe(201);
    expect(body.data).toMatchObject({ name: 'New team', kind: 'team', role: 'admin' });
    expect(await store.findMembership(body.data.id, 'viewer')).toMatchObject({ role: 'admin' });
    expect(store.audit.at(-1)?.action).toBe(AUDIT_ACTIONS.tenantCreated);
  });

  it('refuses an empty name', async () => {
    expect((await makeCreateTenantHandler(deps())(req('viewer', 'POST', { name: '' }), undefined)).status).toBe(400);
  });
});

describe('PATCH /api/v1/tenants/:id', () => {
  it('renames for an admin', async () => {
    const r = await makeUpdateTenantHandler(deps())(req('admin', 'PATCH', { name: 'Renamed' }), ctx({ id: TEAM }));
    expect(r.status).toBe(200);
    expect((await store.getTenant(TEAM))?.name).toBe('Renamed');
  });

  it('is 403 for a viewer', async () => {
    expect((await makeUpdateTenantHandler(deps())(req('viewer', 'PATCH', { name: 'X' }), ctx({ id: TEAM }))).status).toBe(403);
  });

  it('is 403 for an editor', async () => {
    const r = await makeUpdateTenantHandler(deps())(req('editor', 'PATCH', { name: 'X' }), ctx({ id: TEAM }));
    expect(r.status).toBe(403);
  });
});

describe('GET /api/v1/tenants/:id/members', () => {
  it('lists members and seats for any member', async () => {
    const { body } = await json(await makeListMembersHandler(deps())(req('viewer'), ctx({ id: TEAM })));
    const parsed = ApiResultSchema(TenantMembersSchema).parse(body);
    expect(parsed.ok && parsed.data.seats).toBe(4);
    expect(parsed.ok && parsed.data.members).toHaveLength(3);
  });

  it('is 403 for a non-member', async () => {
    const r = await makeListMembersHandler(deps())(req('stranger'), ctx({ id: TEAM }));
    expect(await json(r)).toEqual({ status: 403, body: { ok: false, kind: 'forbidden', message: 'Not a member of this tenant' } });
  });
});

describe('POST /api/v1/tenants/:id/invites', () => {
  const invite = (as: string, body: unknown = { email: 'New@Example.test', role: 'editor' }, id = TEAM) =>
    makeCreateInviteHandler(deps())(req(as, 'POST', body), ctx({ id }));

  it('answers a link for an admin and stores only the hash', async () => {
    const { status, body } = await json(await invite('admin'));
    expect(status).toBe(201);
    const created = InviteCreatedSchema.parse(body.data);
    expect(created.link.startsWith(`${ORIGIN}/invite/`)).toBe(true);
    expect(created.email).toBe('new@example.test');
    expect(created.expiresAt).toBe('2026-12-19T10:00:00.000Z');
    const token = created.link.split('/').at(-1)!;
    expect(store.invites[0]?.tokenHash).not.toContain(token);
    expect(JSON.stringify(store.invites)).not.toContain(token);
  });

  it('is 403 for a viewer and for an editor', async () => {
    expect((await invite('viewer')).status).toBe(403);
    expect((await invite('editor')).status).toBe(403);
    expect(store.invites).toHaveLength(0);
  });

  it('is 403 for a non-member', async () => {
    expect((await invite('stranger')).status).toBe(403);
  });

  it('a personal tenant cannot invite', async () => {
    expect((await json(await invite('admin', undefined, PERSONAL))).body.kind).toBe('conflict');
  });

  it('stops at the seat limit, counting pending invites', async () => {
    expect((await invite('admin', { email: 'a@example.test', role: 'viewer' })).status).toBe(201);
    const { status, body } = await json(await invite('admin', { email: 'b@example.test', role: 'viewer' }));
    expect(status).toBe(409);
    expect(body).toEqual({ ok: false, kind: 'conflict', message: 'seat limit' });
  });

  it('a fresh invite to the same address replaces the pending one and holds no extra seat', async () => {
    const first = await json(await invite('admin', { email: 'a@example.test', role: 'viewer' }));
    const again = await json(await invite('admin', { email: 'A@example.test', role: 'editor' }));
    expect(again.status).toBe(201);
    emails.set('a', 'a@example.test');
    const accept = (link: string) =>
      makeAcceptInviteHandler(deps())(req('a', 'POST', { token: link.split('/').at(-1) }), undefined);
    expect((await accept(first.body.data.link)).status).toBe(409);
    expect(await json(await accept(again.body.data.link))).toMatchObject({ status: 200, body: { data: { role: 'editor' } } });
  });

  it('refuses inviting an existing member', async () => {
    expect((await invite('admin', { email: 'Editor@example.test', role: 'viewer' })).status).toBe(409);
  });
});

describe('POST /api/v1/invites/accept', () => {
  async function linkFor(email: string, role = 'editor') {
    const { body } = await json(await makeCreateInviteHandler(deps())(req('admin', 'POST', { email, role }), ctx({ id: TEAM })));
    return (body.data.link as string).split('/').at(-1)!;
  }
  const accept = (as: string | null, token: string, now = NOW) =>
    makeAcceptInviteHandler({ ...deps(), now: () => now })(req(as, 'POST', { token }), undefined);

  it('joins the tenant with the invited role and logs it', async () => {
    const token = await linkFor('Newbie@Example.test');
    emails.set('newbie', 'newbie@example.TEST');
    const { status, body } = await json(await accept('newbie', token));
    expect(status).toBe(200);
    expect(body.data).toEqual({ tenantId: TEAM, role: 'editor' });
    expect(await store.findMembership(TEAM, 'newbie')).toMatchObject({ role: 'editor' });
    expect(store.audit.at(-1)).toMatchObject({ action: AUDIT_ACTIONS.inviteAccepted, target: 'user:newbie' });
  });

  it('is 403 when the email does not match', async () => {
    const token = await linkFor('someone@example.test');
    emails.set('other', 'other@example.test');
    expect(await json(await accept('other', token))).toMatchObject({ status: 403, body: { kind: 'forbidden' } });
  });

  it('refuses an expired invite', async () => {
    const token = await linkFor('late@example.test');
    emails.set('late', 'late@example.test');
    const later = new Date(NOW.getTime() + 7 * 24 * 3600 * 1000);
    expect(await json(await accept('late', token, later))).toMatchObject({ status: 409, body: { message: 'Invite has expired' } });
  });

  it('refuses a used invite and an unknown token', async () => {
    const token = await linkFor('once@example.test');
    emails.set('once', 'once@example.test');
    expect((await accept('once', token)).status).toBe(200);
    expect((await accept('once', token)).status).toBe(409);
    expect((await accept('once', 'x'.repeat(43))).status).toBe(404);
  });

  it('re-checks the seat limit at accept time', async () => {
    const token = await linkFor('full@example.test');
    emails.set('full', 'full@example.test');
    store.seatsByTenant.set(TEAM, 3);
    expect(await json(await accept('full', token))).toMatchObject({ status: 409, body: { message: 'seat limit' } });
  });

  it('is 401 signed out', async () => {
    expect((await accept(null, 'x'.repeat(43))).status).toBe(401);
  });
});

describe('PATCH /api/v1/tenants/:id/members/:userId', () => {
  const setRole = (as: string, userId: string, role: string) =>
    makeSetRoleHandler(deps())(req(as, 'PATCH', { role }), ctx({ id: TEAM, userId }));

  it('changes a role for an admin and logs it', async () => {
    expect((await setRole('admin', 'viewer', 'editor')).status).toBe(200);
    expect(store.audit.at(-1)).toMatchObject({ action: AUDIT_ACTIONS.roleChanged, meta: { from: 'viewer', to: 'editor' } });
  });

  it('is 403 for a viewer changing roles', async () => {
    expect((await setRole('viewer', 'editor', 'viewer')).status).toBe(403);
  });

  it('is 403 for an editor changing roles', async () => {
    expect((await setRole('editor', 'viewer', 'admin')).status).toBe(403);
    expect(await store.findMembership(TEAM, 'viewer')).toMatchObject({ role: 'viewer' });
  });

  it('refuses demoting the last admin', async () => {
    expect(await json(await setRole('admin', 'admin', 'viewer'))).toMatchObject({ status: 409, body: { kind: 'conflict' } });
  });

  it('is 404 for a user who is not a member', async () => {
    expect((await setRole('admin', 'stranger', 'viewer')).status).toBe(404);
  });
});

describe('DELETE /api/v1/tenants/:id/members/:userId', () => {
  const remove = (as: string, userId: string, id = TEAM) => makeRemoveMemberHandler(deps())(req(as, 'DELETE'), ctx({ id, userId }));

  it('removes for an admin and logs it', async () => {
    expect((await remove('admin', 'editor')).status).toBe(200);
    expect(await store.findMembership(TEAM, 'editor')).toBeNull();
    expect(store.audit.at(-1)).toMatchObject({ action: AUDIT_ACTIONS.memberRemoved, target: 'user:editor' });
  });

  it('is 403 for an editor removing someone else', async () => {
    expect((await remove('editor', 'viewer')).status).toBe(403);
  });

  it('lets any member leave, and points their default back at their personal tenant', async () => {
    seedTenant(store, { id: '00000000-0000-4000-8000-00000000cccc', kind: 'personal' }, [['viewer', 'admin']]);
    store.defaults.set('viewer', TEAM);
    expect((await remove('viewer', 'viewer')).status).toBe(200);
    expect(store.defaults.get('viewer')).toBe('00000000-0000-4000-8000-00000000cccc');
  });

  it('refuses removing the last admin, and anyone from a personal tenant', async () => {
    expect((await remove('admin', 'admin')).status).toBe(409);
    expect((await remove('admin', 'admin', PERSONAL)).status).toBe(409);
  });
});

describe('POST /api/v1/me/default-tenant', () => {
  const setDefault = (as: string | null, tenantId: string) =>
    makeSetDefaultTenantHandler(deps())(req(as, 'POST', { tenantId }), undefined);

  it('sets a tenant the caller belongs to', async () => {
    expect((await setDefault('viewer', TEAM)).status).toBe(200);
    expect(store.defaults.get('viewer')).toBe(TEAM);
  });

  it('is 403 for a tenant the caller is not in, 401 signed out', async () => {
    expect((await setDefault('viewer', PERSONAL)).status).toBe(403);
    expect((await setDefault(null, TEAM)).status).toBe(401);
  });
});
