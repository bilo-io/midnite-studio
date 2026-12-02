// vitest/node: the line edit and the guarded replace against a temp dir.
import { chmod, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { editSecretLine, readSnapshot, replaceIfUnchanged, vaultEntryName } from './secret-line';

const TOKEN = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'secret-line-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('editSecretLine', () => {
  it('replaces only the secret on the named line and reports the variable', () => {
    const before = Buffer.from(`a=1\nexport GITHUB_TOKEN=${TOKEN}\nb=2`);
    const edit = editSecretLine(before, 2, 'X')!;
    expect(edit.next.toString()).toBe('a=1\nexport GITHUB_TOKEN=X\nb=2');
    expect(edit.secret).toBe(TOKEN);
    expect(edit.variable).toBe('GITHUB_TOKEN');
  });

  it('keeps the key in the file and out of the vault, and merges a token wrapped by a key=value match', () => {
    const edit = editSecretLine(Buffer.from(`PASSWORD=hunter2hunter2xyz\n`), 1, 'X')!;
    expect(edit.next.toString()).toBe('PASSWORD=X\n');
    expect(edit.secret).toBe('hunter2hunter2xyz');
    const wrapped = editSecretLine(Buffer.from(`url?token=${TOKEN}-x more\n`), 1, 'X')!;
    // The token= match wraps the ghp_ one and is the same secret: one replacement, nothing past it eaten.
    expect(wrapped.next.toString()).toBe('url?token=X-x more\n');
    expect(wrapped.patterns).toHaveLength(1);
  });

  it('drops a variable name that is itself part of a secret', () => {
    const edit = editSecretLine(Buffer.from(`${TOKEN}:x\n`), 1, 'X')!;
    expect(edit.variable).toBeNull();
  });

  it('is null for a line out of range, a clean line, or bytes that are not UTF-8', () => {
    const before = Buffer.from(`a=1\nexport GITHUB_TOKEN=${TOKEN}\n`);
    expect(editSecretLine(before, 0, 'X')).toBeNull();
    expect(editSecretLine(before, 9, 'X')).toBeNull();
    expect(editSecretLine(before, 1, 'X')).toBeNull();
    expect(editSecretLine(Buffer.concat([Buffer.from([0xff, 0xfe]), before]), 2, 'X')).toBeNull();
  });
});

describe('vaultEntryName', () => {
  it('names the entry after the variable, else the file, in safe characters', () => {
    expect(vaultEntryName('/h/.zshrc', { line: 3, variable: 'GITHUB_TOKEN' })).toBe('guard.GITHUB_TOKEN.L3');
    expect(vaultEntryName('/h/.npmrc', { line: 1, variable: null })).toBe('guard.npmrc.L1');
    expect(vaultEntryName('/h/my file', { line: 1, variable: null })).toBe('guard.my_file.L1');
  });
});

describe('replaceIfUnchanged', () => {
  it('swaps the file in with its mode and leaves no temp file', async () => {
    const path = join(dir, 'f');
    await writeFile(path, 'old');
    await chmod(path, 0o640);
    const snap = (await readSnapshot(path))!;
    expect(await replaceIfUnchanged(path, snap, Buffer.from('new'))).toEqual({ ok: true });
    expect(await readFile(path, 'utf8')).toBe('new');
    expect((await stat(path)).mode & 0o777).toBe(0o640);
    expect(await readdir(dir)).toEqual(['f']);
  });

  it('refuses when the file changed after the snapshot, and cleans up', async () => {
    const path = join(dir, 'f');
    await writeFile(path, 'old');
    const snap = (await readSnapshot(path))!;
    await writeFile(path, 'someone else');
    expect(await replaceIfUnchanged(path, snap, Buffer.from('new'))).toMatchObject({ ok: false });
    expect(await readFile(path, 'utf8')).toBe('someone else');
    expect(await readdir(dir)).toEqual(['f']);
  });
});
