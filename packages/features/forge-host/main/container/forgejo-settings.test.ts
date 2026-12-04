import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { forgejoSettingsStore } from './forgejo-settings';

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});
async function fileWith(content: unknown): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'forgejo-settings-'));
  dirs.push(dir);
  const file = join(dir, 'settings.json');
  await writeFile(file, JSON.stringify(content));
  return file;
}

describe('forgejo settings: a bad egress entry (Phase 119 Theme E)', () => {
  it('drops the per-repo hosts and keeps the sandbox on, instead of falling back to defaults', async () => {
    const file = await fileWith({ startMode: 'always', runnerSandbox: true, runnerEgress: [{ repo: 'me/app', hosts: ['10.0.0.1'] }] });
    expect(await forgejoSettingsStore(file).load()).toEqual({ startMode: 'always', runnerSandbox: true });
  });
  it('keeps valid entries as they are', async () => {
    const file = await fileWith({ startMode: 'manual', runnerSandbox: true, runnerEgress: [{ repo: 'me/app', hosts: ['crates.io'] }] });
    expect((await forgejoSettingsStore(file).load()).runnerEgress).toEqual([{ repo: 'me/app', hosts: ['crates.io'] }]);
  });
});

describe('forgejo settings: bad job hardening (Phase 119 Theme E item 1)', () => {
  it('drops the hardening (off) and keeps the sandbox and its caps on', async () => {
    const file = await fileWith({ startMode: 'always', runnerSandbox: true, runnerCaps: { cpus: 4 }, runnerHardening: { jobUid: 0 } });
    expect(await forgejoSettingsStore(file).load()).toEqual({ startMode: 'always', runnerSandbox: true, runnerCaps: { cpus: 4 } });
  });
  it('drops it alongside a bad egress entry', async () => {
    const file = await fileWith({ startMode: 'always', runnerSandbox: true, runnerEgress: [{ repo: 'me/app', hosts: ['10.0.0.1'] }], runnerHardening: { workspaceTmpfsMb: 1 } });
    expect(await forgejoSettingsStore(file).load()).toEqual({ startMode: 'always', runnerSandbox: true });
  });
  it('keeps valid hardening', async () => {
    const file = await fileWith({ startMode: 'manual', runnerSandbox: true, runnerHardening: { jobUid: 1001, workspaceTmpfsMb: 4096 } });
    expect((await forgejoSettingsStore(file).load()).runnerHardening).toEqual({ jobUid: 1001, workspaceTmpfsMb: 4096 });
  });
});

describe('forgejo settings: a bad host-runner entry (Phase 119 Theme L)', () => {
  it('drops the trusted list (no host jobs) and keeps every other setting', async () => {
    const file = await fileWith({ startMode: 'always', runnerSandbox: true, hostRunner: { trustedRepos: ['not a repo'] } });
    expect(await forgejoSettingsStore(file).load()).toEqual({ startMode: 'always', runnerSandbox: true });
  });
  it('drops both when both are bad', async () => {
    const file = await fileWith({ startMode: 'always', runnerEgress: [{ repo: 'me/app', hosts: ['10.0.0.1'] }], hostRunner: { trustedRepos: ['x'] } });
    expect(await forgejoSettingsStore(file).load()).toEqual({ startMode: 'always' });
  });
  it('keeps a valid list', async () => {
    const file = await fileWith({ startMode: 'manual', hostRunner: { trustedRepos: ['me/app'], timeoutMinutes: 30 } });
    expect((await forgejoSettingsStore(file).load()).hostRunner).toEqual({ trustedRepos: ['me/app'], timeoutMinutes: 30 });
  });
  it('keeps a remote Mac (L.6), and drops the host-runner entry for one that is not user@host', async () => {
    const good = await fileWith({ startMode: 'manual', hostRunner: { trustedRepos: ['me/app'], remoteMac: 'admin@mac-mini.local' } });
    expect((await forgejoSettingsStore(good).load()).hostRunner?.remoteMac).toBe('admin@mac-mini.local');
    const bad = await fileWith({ startMode: 'manual', hostRunner: { trustedRepos: ['me/app'], remoteMac: '-oProxyCommand=evil@x' } });
    expect((await forgejoSettingsStore(bad).load()).hostRunner).toBeUndefined();
  });
});
