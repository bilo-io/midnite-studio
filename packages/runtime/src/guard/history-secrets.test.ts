// vitest/node: the opt-in history pass against a real throwaway repo (git log is read-only), plus the bounds.
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { secretsInHistoryCheck } from './checks/secrets-in-history';
import { createGuardResolvers } from './resolvers';
import { historyLogArgs, isPartialClone, resolveHistorySecrets, scanHistoryLog, spawnCapped, type ExecCapped } from './history-secrets';

const TOKEN = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
let repo: string;
const git = (...args: string[]) =>
  execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { encoding: 'utf8' });

beforeEach(async () => {
  repo = await mkdtemp(join(tmpdir(), 'guard-history-'));
  git('init', '-q', '-b', 'main');
  await writeFile(join(repo, 'README.md'), 'hello\n');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  await writeFile(join(repo, 'config.sh'), `export GITHUB_TOKEN=${TOKEN}\n`);
  git('add', '.');
  git('commit', '-q', '-m', 'oops');
  await writeFile(join(repo, 'config.sh'), 'export GITHUB_TOKEN=$(security find-generic-password -w)\n');
  git('commit', '-q', '-am', 'fix');
});
afterEach(async () => {
  await rm(repo, { recursive: true, force: true });
});

describe('history secrets pass', () => {
  it('finds the token a past commit added, masked, and leaves the repo exactly as it was', async () => {
    const before = [git('rev-parse', 'HEAD'), git('status', '--porcelain'), (await readdir(join(repo, '.git'))).sort().join(',')];
    const hits = await resolveHistorySecrets([repo]);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ repo, file: 'config.sh', line: 1, commit: git('rev-parse', 'HEAD~1').trim() });
    expect(JSON.stringify(hits)).not.toContain(TOKEN.slice(4, 30));
    expect(hits[0]!.masked).toBe(`…${TOKEN.slice(-4)}`);
    expect([git('rev-parse', 'HEAD'), git('status', '--porcelain'), (await readdir(join(repo, '.git'))).sort().join(',')]).toEqual(before);

    const findings = secretsInHistoryCheck.run({ historySecrets: hits }) as { severity: string; detail: string; fingerprint: string }[];
    expect(findings).toHaveLength(1);
    expect(findings[0]!.severity).toBe('high');
    expect(findings[0]!.detail).toMatch(/rotate/);
    expect(JSON.stringify(findings)).not.toContain(TOKEN.slice(4, 30));
  });

  it('is bounded: the commit cap is in the argv, and a byte cap stops the read', async () => {
    expect(historyLogArgs(repo, 200)).toContain('-n200');
    expect(historyLogArgs(repo)).toEqual(expect.arrayContaining(['--no-ext-diff', '--no-textconv', '--no-color', '--no-show-signature', 'protocol.allow=never', 'core.fsmonitor=false']));
    const capped = await spawnCapped('git', historyLogArgs(repo), { maxBytes: 64, timeoutMs: 10_000 });
    expect(capped.truncated).toBe(true);
    expect(Buffer.byteLength(capped.stdout)).toBeLessThanOrEqual(64);
    const seen: number[] = [];
    const exec: ExecCapped = async (file, args, limits) => {
      if (args.includes('log')) seen.push(limits.maxBytes);
      return spawnCapped(file, args, limits);
    };
    await resolveHistorySecrets([repo], exec, { maxBytes: 1234 });
    expect(seen).toEqual([1234]);
  });

  it('skips a partial clone, whose git log would fetch from its remote', async () => {
    expect(await isPartialClone(repo, spawnCapped)).toBe(false);
    git('config', 'remote.origin.promisor', 'true');
    expect(await isPartialClone(repo, spawnCapped)).toBe(true);
    await expect(resolveHistorySecrets([repo])).rejects.toThrow(/history could be read/);
  });

  it('throws when nothing could be read, and skips a malformed chunk', async () => {
    await expect(resolveHistorySecrets([])).rejects.toThrow(/no repository/);
    await expect(resolveHistorySecrets([join(repo, 'nope')])).rejects.toThrow(/history could be read/);
    expect((await scanHistoryLog(repo, 'garbage\0more')).hits).toEqual([]);
  });

  it('is off unless the composer turned it on', () => {
    const base = { userData: repo, home: repo, repos: () => [repo], fetch: async () => new Response('') };
    expect(createGuardResolvers(base)).not.toHaveProperty('historySecrets');
    expect(createGuardResolvers({ ...base, scanGitHistory: () => false })).not.toHaveProperty('historySecrets');
    expect(createGuardResolvers({ ...base, scanGitHistory: () => true })).toHaveProperty('historySecrets');
  });
});
