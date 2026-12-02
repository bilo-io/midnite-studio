import { spawn } from 'node:child_process';

import { scanDiff } from '@midnite/studio-shared';

import type { HistorySecret } from './checks/secrets-in-history';

/**
 * Phase 122 Theme D's opt-in deeper pass: `git log -p` over the last commits of each open repo, scanned for the
 * same secret shapes as the dotfile pass. Read-only (`git log` never writes the repo), bounded three ways (commit
 * count, bytes read per repo, findings kept per repo), and it hands the check the masked form only — the value never
 * leaves this function.
 */

/** Commits read per repo (the plan's 200). */
export const HISTORY_MAX_COMMITS = 200;
/** Bytes of `git log -p` output read per repo; the read stops (and git is killed) past this. */
export const HISTORY_MAX_BYTES = 8 * 1024 * 1024;
/** Findings kept per repo: past this a repo is plainly full of them and more rows add nothing. */
export const HISTORY_MAX_FINDINGS_PER_REPO = 50;
/** Repos read per sweep. */
export const HISTORY_MAX_REPOS = 20;
/** A diff line longer than this (minified bundles, lockfile blobs) is not scanned. */
const MAX_LINE = 4_000;
const TIMEOUT_MS = 60_000;
const BOUNDARY = 'MIDNITE-GUARD-COMMIT';

/** Runs a binary and returns at most `maxBytes` of its stdout; `truncated` when it had more. Never a shell. */
export type ExecCapped = (
  file: string,
  args: readonly string[],
  limits: { maxBytes: number; timeoutMs: number },
) => Promise<{ stdout: string; truncated: boolean }>;

/** The default {@link ExecCapped}: `spawn` with no shell, killed once the cap or the timeout is reached. */
export const spawnCapped: ExecCapped = (file, args, { maxBytes, timeoutMs }) =>
  new Promise((resolve, reject) => {
    const child = spawn(file, [...args], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
    const chunks: Buffer[] = [];
    let size = 0;
    let truncated = false;
    const timer = setTimeout(() => {
      truncated = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      if (truncated) return;
      const room = maxBytes - size;
      if (chunk.length >= room) {
        chunks.push(chunk.subarray(0, room));
        size = maxBytes;
        truncated = true;
        child.kill('SIGKILL');
        return;
      }
      chunks.push(chunk);
      size += chunk.length;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (!truncated && code !== 0) {
        reject(new Error(`${file} exited ${code}`));
        return;
      }
      resolve({ stdout: Buffer.concat(chunks).toString('utf8'), truncated });
    });
  });

/** The `git log` argv: patches only, no colour, no external diff or textconv driver, no pager, newest first. */
export function historyLogArgs(repo: string, maxCommits = HISTORY_MAX_COMMITS): string[] {
  return [
    '-C', repo,
    '--no-pager',
    '-c', 'core.quotePath=false',
    // A repo's own config must not run anything: no fsmonitor hook (diff drivers are off by the flags below).
    '-c', 'core.fsmonitor=false',
    'log', '-p', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames',
    `-n${maxCommits}`,
    `--format=${BOUNDARY}%x00%H%x00`,
  ];
}

/**
 * The secrets in one repo's `git log -p` output, as masked hits. A chunk cut short by the byte cap is scanned for
 * what it holds; yields to the event loop between commits so a long log does not hold the main process.
 */
export async function scanHistoryLog(repo: string, stdout: string): Promise<{ hits: HistorySecret[]; commits: number }> {
  const hits: HistorySecret[] = [];
  let commits = 0;
  for (const chunk of stdout.split(`${BOUNDARY}\0`)) {
    const nul = chunk.indexOf('\0');
    if (nul <= 0) continue;
    const commit = chunk.slice(0, nul);
    if (!/^[0-9a-f]{40,64}$/.test(commit)) continue;
    commits++;
    const diff = chunk
      .slice(nul + 1)
      .split('\n')
      .filter((line) => line.length <= MAX_LINE)
      .join('\n');
    for (const f of scanDiff(diff, { commit })) {
      if (!f.file) continue;
      hits.push({ repo, commit, file: f.file, line: f.line, pattern: f.pattern, masked: f.masked });
      if (hits.length >= HISTORY_MAX_FINDINGS_PER_REPO) return { hits, commits };
    }
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  return { hits, commits };
}

/** The `historySecrets` input: every open repo's recent history, bounded per repo. Throws when no repo could be read. */
export async function resolveHistorySecrets(
  repos: readonly string[],
  exec: ExecCapped = spawnCapped,
  limits: { maxCommits?: number; maxBytes?: number } = {},
): Promise<HistorySecret[]> {
  if (repos.length === 0) throw new Error('no repository is open');
  const out: HistorySecret[] = [];
  let read = 0;
  for (const repo of repos.slice(0, HISTORY_MAX_REPOS)) {
    let result: { stdout: string; truncated: boolean };
    try {
      result = await exec('git', historyLogArgs(repo, limits.maxCommits), { maxBytes: limits.maxBytes ?? HISTORY_MAX_BYTES, timeoutMs: TIMEOUT_MS });
    } catch {
      continue;
    }
    read++;
    out.push(...(await scanHistoryLog(repo, result.stdout)).hits);
  }
  if (read === 0) throw new Error('no repository history could be read');
  return out;
}
