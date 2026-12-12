import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ROLES } from '@midnite/studio-shared/account';
import { ACTIONS, can } from '@midnite/studio-shared/rbac';
import { describe, expect, it } from 'vitest';

import type { SessionUser } from '../auth/session';
import { makeAuthz, type Membership } from './authz';

const TENANT = '00000000-0000-4000-8000-0000000000aa';
const user = (userId: string) => ({ userId, email: `${userId}@example.test` }) as SessionUser;
const req = (as: string | null) => new Request('https://a.test/x', { headers: as ? { 'x-user': as } : {} });

function authzWith(members: Membership[]) {
  return makeAuthz({
    resolveSession: async (r) => {
      const id = r.headers.get('x-user');
      return id ? user(id) : null;
    },
    findMembership: async (tenantId, userId) => members.find((m) => m.tenantId === tenantId && m.userId === userId) ?? null,
  });
}

describe('authz', () => {
  const members: Membership[] = ROLES.map((role) => ({ tenantId: TENANT, userId: role, role }));
  const authz = authzWith(members);

  it('is 401 signed out', async () => {
    const gate = await authz.requireMember(req(null), TENANT);
    expect(gate instanceof Response && gate.status).toBe(401);
  });

  it('is 403 for a non-member', async () => {
    const gate = await authz.requireMember(req('stranger'), TENANT);
    expect(gate instanceof Response && gate.status).toBe(403);
    expect(gate instanceof Response && (await gate.json()).kind).toBe('forbidden');
  });

  it('is 400 for a malformed tenant id', async () => {
    const gate = await authz.requireMember(req('admin'), 'not-a-uuid');
    expect(gate instanceof Response && gate.status).toBe(400);
  });

  it('answers the user and membership for a member', async () => {
    const gate = await authz.requireMember(req('viewer'), TENANT);
    expect(gate).toMatchObject({ user: { userId: 'viewer' }, membership: { role: 'viewer' } });
  });

  // requireCan follows the rbac table for every role × action.
  for (const role of ROLES) {
    for (const action of ACTIONS) {
      it(`requireCan('${action}') ${can(role, action) ? 'admits' : 'refuses'} ${role}`, async () => {
        const gate = await authz.requireCan(action)(req(role), TENANT);
        if (can(role, action)) expect(gate).not.toBeInstanceOf(Response);
        else expect(gate instanceof Response && gate.status).toBe(403);
      });
    }
  }
});

describe('no inline role checks in the routes', () => {
  const apiDir = fileURLToPath(new URL('../app/api', import.meta.url));
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
    });

  it('src/app/api never compares a role (use authz.requireCan)', () => {
    const offenders = files(apiDir).filter((path) => /role\s*[!=]==/.test(readFileSync(path, 'utf8')));
    expect(offenders.map((p) => relative(apiDir, p))).toEqual([]);
  });
});
