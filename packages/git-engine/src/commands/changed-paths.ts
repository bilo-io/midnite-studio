import { execGit } from '../exec/git-exec';

/**
 * The paths each commit changed, in one `git log --no-walk` rather than a process per sha (Phase 94
 * Theme G's run footprint). Same parent rule as the inspector's numstat: a merge against its first
 * parent, a root commit against the empty tree. NUL-delimited end to end; a record is
 * `\x01<sha>\0\n<path>\0<path>\0…`. A batch git refuses (one unknown sha) is retried a sha at a time,
 * so the bad one is absent and the rest still answer.
 */
export async function readChangedPaths(repoPath: string, shas: readonly string[]): Promise<Record<string, string[]>> {
  if (shas.length === 0) return {};
  const batch = await readBatch(repoPath, shas);
  if (batch !== null || shas.length === 1) return batch ?? {};
  const singles = await Promise.all(shas.map((sha) => readBatch(repoPath, [sha])));
  return Object.assign({}, ...singles.filter((single) => single !== null));
}

async function readBatch(repoPath: string, shas: readonly string[]): Promise<Record<string, string[]> | null> {
  const res = await execGit(repoPath, [
    'log',
    '--no-walk=unsorted',
    '--name-only',
    '-z',
    '--diff-merges=first-parent',
    '--root',
    '--format=%x01%H',
    '--end-of-options',
    ...shas,
    '--',
  ]);
  if (res.exitCode !== 0) return null;
  return parseChangedPaths(res.stdout);
}

/** Exported for its unit test. */
export function parseChangedPaths(payload: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const record of payload.split('\x01')) {
    if (record.length === 0) continue;
    const [sha = '', ...rest] = record.split('\x00');
    if (sha.length === 0) continue;
    out[sha] = rest.map((token) => token.replace(/^\n/, '')).filter((token) => token.length > 0);
  }
  return out;
}
