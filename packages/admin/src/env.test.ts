import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { AdminEnvSchema, parseAdminEnv } from './env';

describe('admin env', () => {
  it('.env.example lists exactly the keys env.ts reads', () => {
    const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
    const keys = [...example.matchAll(/^([A-Z0-9_]+)=/gm)].map((m) => m[1]);
    expect(keys.sort()).toEqual(Object.keys(AdminEnvSchema.shape).sort());
  });

  it('names missing keys, never values', () => {
    expect(() => parseAdminEnv({ ADMIN_APP_SECRET: 'short' })).toThrow(/MIDNITE_SERVER_ORIGIN, ADMIN_APP_SECRET, ADMIN_SESSION_SECRET/);
  });

  it('trims a trailing slash off the origin', () => {
    const env = parseAdminEnv({ MIDNITE_SERVER_ORIGIN: 'https://srv.test/', ADMIN_APP_SECRET: 'a'.repeat(32), ADMIN_SESSION_SECRET: 'b'.repeat(32) });
    expect(env.MIDNITE_SERVER_ORIGIN).toBe('https://srv.test');
  });
});
