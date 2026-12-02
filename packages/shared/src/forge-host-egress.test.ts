import { describe, expect, it } from 'vitest';

import { FORGE_HOST_EGRESS_DEFAULT_HOSTS, ForgeHostSettingsSchema, forgeHostEgressHostValid } from './forge-host';

describe('forge-host egress allowlist (Phase 119 Theme E)', () => {
  it('accepts host names and .domain entries', () => {
    for (const h of ['crates.io', '.crates.io', 'a-b.example.co.uk', 'x1.y2.dev']) expect(forgeHostEgressHostValid(h)).toBe(true);
    for (const h of FORGE_HOST_EGRESS_DEFAULT_HOSTS) expect(forgeHostEgressHostValid(h)).toBe(true);
  });
  it('refuses IPs, wildcards, ports, schemes, single labels, upper case and anything that could reach squid.conf syntax', () => {
    for (const h of [
      '',
      'localhost',
      '.com',
      '10.0.0.1',
      '.1.2.3.4',
      '1.2.3.4.5',
      '*.example.org',
      'example.org:443',
      'http://example.org',
      'example.org/path',
      'Example.org',
      ' example.org',
      'example.org\nhttp_access allow all',
      'example.org all',
      '-bad.example.org',
      'a..b.org',
      '::1',
    ])
      expect(forgeHostEgressHostValid(h), h).toBe(false);
  });
  it('settings without runnerEgress still parse, and an entry is validated at the boundary', () => {
    expect(ForgeHostSettingsSchema.safeParse({ startMode: 'manual' }).success).toBe(true);
    expect(ForgeHostSettingsSchema.safeParse({ startMode: 'manual', runnerEgress: [{ repo: 'me/app', hosts: ['crates.io'] }] }).success).toBe(true);
    for (const repo of ['me', '../x/app', 'me/..', '.me/app', 'me/app/extra', 'me /app'])
      expect(ForgeHostSettingsSchema.safeParse({ startMode: 'manual', runnerEgress: [{ repo, hosts: [] }] }).success, repo).toBe(false);
    expect(ForgeHostSettingsSchema.safeParse({ startMode: 'manual', runnerEgress: [{ repo: 'me/app', hosts: ['10.0.0.1'] }] }).success).toBe(false);
  });
});
