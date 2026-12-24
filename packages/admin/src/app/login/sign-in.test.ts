import { describe, expect, it } from 'vitest';

import { createServerApi } from '../../lib/server-api';
import { SESSION_COOKIE, unsealSession } from '../../lib/session-cookie';
import { performSignIn } from './sign-in';

const SECRET = 'k'.repeat(40);
const TOKEN = 'raw-admin-token-xyz';

function apiAnswering(answer: unknown, status = 200) {
  return createServerApi({
    origin: 'https://srv.test',
    appSecret: 'a'.repeat(40),
    fetch: (async () => new Response(JSON.stringify(answer), { status })) as unknown as typeof fetch,
  });
}

const form = (email: string, password: string) => {
  const f = new FormData();
  f.set('email', email);
  f.set('password', password);
  return f;
};

describe('the login action', () => {
  it('seals the token into the cookie and returns NOTHING the client could read it from', async () => {
    const cookies: { name: string; value: string; options: Record<string, unknown> }[] = [];
    const api = apiAnswering({
      ok: true,
      data: { token: TOKEN, expiresAt: '2099-01-01T00:00:00.000Z', admin: { userId: 'admin-1', email: 'root@example.test', name: null } },
    });
    const state = await performSignIn(form('root@example.test', 'pw'), {
      signIn: api.signIn,
      sessionSecret: SECRET,
      setCookie: (name, value, options) => cookies.push({ name, value, options }),
    });
    expect(state).toEqual({ error: null });
    expect(JSON.stringify(state)).not.toContain(TOKEN);
    expect(cookies).toHaveLength(1);
    expect(cookies[0]!.name).toBe(SESSION_COOKIE);
    expect(cookies[0]!.value).not.toContain(TOKEN);
    expect(cookies[0]!.options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'strict' });
    expect((await unsealSession(cookies[0]!.value, SECRET))?.token).toBe(TOKEN);
  });

  it('answers a wrong password with a message and sets no cookie', async () => {
    let set = 0;
    const state = await performSignIn(form('root@example.test', 'nope'), {
      signIn: apiAnswering({ ok: false, kind: 'unauthorized', message: 'x' }, 401).signIn,
      sessionSecret: SECRET,
      setCookie: () => {
        set += 1;
      },
    });
    expect(state.error).toMatch(/wrong email or password/i);
    expect(set).toBe(0);
  });

  it('wants both fields', async () => {
    const state = await performSignIn(form('', ''), { signIn: apiAnswering({}).signIn, sessionSecret: SECRET, setCookie: () => {} });
    expect(state.error).toBeTruthy();
  });
});
