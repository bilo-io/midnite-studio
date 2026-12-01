import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FORGE_IMAGES } from './forge-images';
import {
  backupForgejoDatabase,
  compareForgejoVersions,
  forgejoImageVersion,
  planForgejoUpgrade,
  readForgejoImageRecord,
  writeForgejoImageRecord,
  type ForgejoImageRecord,
} from './forgejo-upgrade';

const record = (tag: string, digest = 'sha256:' + '1'.repeat(64)): ForgejoImageRecord => ({ repository: 'r', tag, digest, at: 'x' });

describe('forgejo upgrade planning', () => {
  it('reads the release out of a tag', () => {
    expect(forgejoImageVersion('15.0.12-rootless')).toBe('15.0.12');
    expect(forgejoImageVersion('v16.1')).toBe('16.1');
    expect(forgejoImageVersion('latest')).toBeNull();
  });

  it('compares numerically', () => {
    expect(compareForgejoVersions('15.0.9', '15.0.12')).toBe(-1);
    expect(compareForgejoVersions('16', '15.9.9')).toBe(1);
    expect(compareForgejoVersions('15.0', '15.0.0')).toBe(0);
  });

  it('plans fresh / same / upgrade / downgrade', () => {
    const pin = FORGE_IMAGES.forgejo;
    expect(planForgejoUpgrade(null, pin).kind).toBe('fresh');
    expect(planForgejoUpgrade(record(pin.tag, pin.digest), pin).kind).toBe('same');
    expect(planForgejoUpgrade(record('15.0.1-rootless'), pin).kind).toBe('upgrade');
    // A rebuilt image of the same release is still a new digest: back up, then run.
    expect(planForgejoUpgrade(record(pin.tag), pin).kind).toBe('upgrade');
    expect(planForgejoUpgrade(record('16.0.0-rootless'), pin).kind).toBe('downgrade');
    expect(planForgejoUpgrade(record('nightly'), pin).kind).toBe('upgrade');
  });
});

describe('forgejo image record and backup (on disk)', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'forgejo-upgrade-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('round-trips the record at 0600 and reads null when absent', async () => {
    expect(await readForgejoImageRecord(root)).toBeNull();
    await writeForgejoImageRecord(root, FORGE_IMAGES.forgejo, () => 0);
    const read = await readForgejoImageRecord(root);
    expect(read).toMatchObject({ tag: FORGE_IMAGES.forgejo.tag, digest: FORGE_IMAGES.forgejo.digest, at: '1970-01-01T00:00:00.000Z' });
    expect((await stat(join(root, 'image.json'))).mode & 0o777).toBe(0o600);
  });

  it('refuses a malformed record rather than treating it as fresh', async () => {
    await writeFile(join(root, 'image.json'), '{"tag":1}');
    await expect(readForgejoImageRecord(root)).rejects.toThrow(/not a valid image record/);
    await writeFile(join(root, 'image.json'), '{not json');
    await expect(readForgejoImageRecord(root)).rejects.toThrow(/not a valid image record/);
  });

  it('copies db/ to backups/db-<tag>-<time>', async () => {
    await mkdir(join(root, 'db'));
    await writeFile(join(root, 'db', 'forgejo.db'), 'sqlite');
    const where = await backupForgejoDatabase(root, record('15.0.3-rootless'), () => 0);
    expect(where).toBe(join(root, 'backups', 'db-15.0.3-rootless-1970-01-01T00-00-00-000Z'));
    expect(await readFile(join(where, 'forgejo.db'), 'utf8')).toBe('sqlite');
    expect(await readdir(join(root, 'backups'))).toHaveLength(1);
    expect((await stat(join(root, 'backups'))).mode & 0o777).toBe(0o700);
  });
});
