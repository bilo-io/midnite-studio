import { readFileSync } from 'node:fs';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { ENV_GROUPS, EnvError, getEnv, parseEnvGroup, resetEnvCache } from './env';

const fullAuth = {
  BETTER_AUTH_SECRET: 's',
  BETTER_AUTH_URL: 'https://account.example.com',
  GITHUB_CLIENT_ID: 'gh-id',
  GITHUB_CLIENT_SECRET: 'gh-secret',
  GOOGLE_CLIENT_ID: 'g-id',
  GOOGLE_CLIENT_SECRET: 'g-secret',
};

afterEach(() => {
  resetEnvCache();
  vi.unstubAllEnvs();
});

describe('parseEnvGroup', () => {
  it('parses a complete group', () => {
    expect(parseEnvGroup('db', { DATABASE_URL: 'postgres://x' })).toEqual({ DATABASE_URL: 'postgres://x' });
  });

  it('names every missing key, and treats a blank value as missing', () => {
    const run = () => parseEnvGroup('stripe', { STRIPE_SECRET_KEY: 'sk', STRIPE_WEBHOOK_SECRET: '  ' });
    expect(run).toThrow(EnvError);
    try {
      run();
    } catch (error) {
      expect((error as EnvError).keys).toEqual(['STRIPE_WEBHOOK_SECRET', 'STRIPE_PRICE_PRO_MONTHLY', 'STRIPE_PRICE_TEAM_MONTHLY']);
      expect((error as Error).message).toContain('"stripe"');
    }
  });

  it('never puts a value in the error message', () => {
    expect(() => parseEnvGroup('auth', { ...fullAuth, BETTER_AUTH_URL: 'not a url hunter2' })).toThrow(/BETTER_AUTH_URL/);
    expect(() => parseEnvGroup('auth', { ...fullAuth, BETTER_AUTH_URL: 'not a url hunter2' })).not.toThrow(/hunter2/);
  });

  it('accepts only an http(s) BETTER_AUTH_URL', () => {
    expect(() => parseEnvGroup('auth', { ...fullAuth, BETTER_AUTH_URL: 'javascript:alert(1)' })).toThrow(/BETTER_AUTH_URL/);
    expect(parseEnvGroup('auth', { ...fullAuth, BETTER_AUTH_URL: 'http://localhost:4100' }).BETTER_AUTH_URL).toBe('http://localhost:4100');
  });

  it('splits MIDNITE_ADMIN_EMAILS into a lower-cased list, empty when absent', () => {
    expect(parseEnvGroup('auth', fullAuth).MIDNITE_ADMIN_EMAILS).toEqual([]);
    expect(parseEnvGroup('auth', { ...fullAuth, MIDNITE_ADMIN_EMAILS: ' A@x.io, ,b@y.io ' }).MIDNITE_ADMIN_EMAILS).toEqual([
      'a@x.io',
      'b@y.io',
    ]);
  });

  it('parses only the group asked for', () => {
    expect(parseEnvGroup('admin', { ADMIN_APP_SECRET: 'a' })).toEqual({ ADMIN_APP_SECRET: 'a' });
  });
});

describe('getEnv', () => {
  it('reads process.env on first use and caches the group', () => {
    vi.stubEnv('DATABASE_URL', 'postgres://first');
    expect(getEnv('db').DATABASE_URL).toBe('postgres://first');
    vi.stubEnv('DATABASE_URL', 'postgres://second');
    expect(getEnv('db').DATABASE_URL).toBe('postgres://first');
  });

  it('throws only for the group that is incomplete', () => {
    vi.stubEnv('DATABASE_URL', 'postgres://x');
    vi.stubEnv('ADMIN_APP_SECRET', '');
    expect(getEnv('db').DATABASE_URL).toBe('postgres://x');
    expect(() => getEnv('admin')).toThrow(/ADMIN_APP_SECRET/);
  });
});

describe('.env.example', () => {
  const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
  const lines = example.split('\n').filter((line) => /^[A-Z0-9_]+=/.test(line));

  it('lists every key of every group', () => {
    const listed = lines.map((line) => line.split('=')[0]).sort();
    const contract = Object.values(ENV_GROUPS)
      .flatMap((schema) => Object.keys(schema.shape))
      .sort();
    expect(listed).toEqual(contract);
  });

  it('carries no values', () => {
    expect(lines.filter((line) => !line.endsWith('='))).toEqual([]);
  });
});
