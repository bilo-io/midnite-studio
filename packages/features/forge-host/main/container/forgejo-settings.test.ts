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
