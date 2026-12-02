import { describe, expect, it } from 'vitest';

import { FORGE_HOST_EGRESS_DEFAULT_HOSTS, ForgeHostSettingsSchema, forgeHostEgressHostValid } from './forge-host';

describe('forge-host egress allowlist (Phase 119 Theme E)', () => {
  it('accepts host names and .domain entries', () => {
    for (const h of ['crates.io', '.crates.io', 'a-b.example.co.uk', 'me.github.io', '.my-bucket.s3.amazonaws.com', 'x1.y2.dev']) expect(forgeHostEgressHostValid(h)).toBe(true);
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
      'host.docker.internal',
      '.docker.internal',
      'printer.local',
      'app.localhost',
      '10.0.0.1.nip.io',
      '.nip.io',
      '.sslip.io',
      '.github.io',
      '.co.uk',
      '.amazonaws.com',
    ])
      expect(forgeHostEgressHostValid(h), h).toBe(false);
  });
  it('settings without runnerEgress still parse, and an entry is validated at the boundary', () => {
    expect(ForgeHostSettingsSchema.safeParse({ startMode: 'manual' }).success).toBe(true);
    expect(ForgeHostSettingsSchema.safeParse({ startMode: 'manual', runnerEgress: [{ repo: 'me/app', hosts: ['crates.io'] }] }).success).toBe(true);
    for (const repo of ['me', '../x/app', 'me/..', '.me/app', 'me/app/extra', 'me /app'])
      expect(ForgeHostSettingsSchema.safeParse({ startMode: 'manual', runnerEgress: [{ repo, hosts: [] }] }).success, repo).toBe(false);
    expect(ForgeHostSettingsSchema.safeParse({ startMode: 'manual', runnerEgress: [{ repo: 'me/app', hosts: ['10.0.0.1'] }] }).success).toBe(false);
    const many = Array.from({ length: 6 }, (_, i) => ({ repo: `me/r${i}`, hosts: Array.from({ length: 100 }, (_, j) => `h${j}.r${i}.dev`) }));
    expect(ForgeHostSettingsSchema.safeParse({ startMode: 'manual', runnerEgress: many }).success).toBe(false);
    expect(ForgeHostSettingsSchema.safeParse({ startMode: 'manual', runnerEgress: many.slice(0, 5) }).success).toBe(true);
  });
});
