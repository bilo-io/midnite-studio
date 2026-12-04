import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TempRepo, execGit } from '@midnite/studio-git-engine';
import {
  defaultMirrorRoot,
  listRefs,
  loadMirrorConfig,
  mirrorPaths,
  readManifest,
  type ForgeReadAdapter,
} from '@midnite/studio-feature-forge-host/main';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' } }));
vi.mock('../log', () => ({ defaultLogger: { warn: vi.fn(), info: vi.fn() } }));

import { defaultLogger } from '../log';
import { createStudioMirrorHost, type MirrorForgePorts } from './mirror-host-wiring';

/**
 * Phase 119 Theme A's acceptance through Studio's own composition: a fresh profile (no mirrors.json state,
 * no mirror on disk, default root under its home) with one repo picked mirrors that repo and its forge
 * issues in a single run of `createStudioMirrorHost`, the adapter reached through the forge ports exactly
 * as main reaches the forge feature. Only the forge is faked; git, the lease, the scheduler, the refresh,
 * the metadata composer and the manifest are the real ones, against a local bare repository.
 */

const repo = { host: 'example.test', owner: 'me', repo: 'thing' };
const cli = { reason: 'ready' as const, binPath: null, hint: '' };

let dir: string;
let home: string;
let upstream: TempRepo;
let origin: string;

const issue = (number: number) => ({
  id: `I${number}`,
  number,
  title: `issue ${number}`,
  state: 'open' as const,
  author: 'a',
  labels: [],
  assignees: [],
  updatedAt: '2020-01-01T00:00:00Z',
  createdAt: null,
  url: '',
  milestone: null,
});

function fakeAdapter(): ForgeReadAdapter {
  return {
    kind: 'github',
    listIssues: vi.fn(async () => ({ cli, issues: [issue(1), issue(2)], disabled: false, error: null })),
    listPulls: vi.fn(async () => ({ cli, pulls: [], error: null })),
    issueComments: vi.fn(async (_f, n: number) => ({
      cli,
      comments: [{ id: `c${n}`, kind: 'comment' as const, author: 'a', body: 'b', createdAt: '2020-01-01T00:00:00Z', url: '', reviewState: null }],
      error: null,
    })),
    pullComments: vi.fn(async () => ({ cli, comments: [], error: null })),
    pullThreads: vi.fn(async () => ({ cli, threads: [], error: null })),
  };
}

/** The forge feature's lookups for the fixture: its path parses as a GitHub repo, `gh` is signed in as `octocat`. */
function ports(adapter: ForgeReadAdapter | null): MirrorForgePorts {
  return {
    parse: ((url: string) => (url === origin ? { ...repo, kind: 'github' } : null)) as MirrorForgePorts['parse'],
    activeAccountFor: (async () => null) as MirrorForgePorts['activeAccountFor'],
    adapterFor: (() => adapter) as unknown as MirrorForgePorts['adapterFor'],
    githubWhoami: (async () => ({ login: 'octocat', displayName: '', avatarUrl: null })) as MirrorForgePorts['githubWhoami'],
  };
}

/** What the Mirrors view's `saveSelection` leaves behind on a fresh profile: one repo picked, no state, no root. */
async function pick(configFile: string): Promise<void> {
  await mkdir(join(configFile, '..'), { recursive: true });
  await writeFile(configFile, JSON.stringify({ version: 1, interval: 'daily', picked: true, repos: [{ ...repo, url: origin }], state: {} }));
}

const ndjsonIds = async (file: string) => (await readFile(file, 'utf8')).trim().split('\n').map((l) => (JSON.parse(l) as { id: unknown }).id);

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'studio-mirror-accept-'));
  home = join(dir, 'home');
  upstream = await TempRepo.create();
  await upstream.commitFile('a.txt', 'one\n', 'first');
  await upstream.git(['branch', 'topic']);
  await upstream.git(['tag', '-a', 'v1', '-m', 'release one']);
  origin = join(dir, 'origin', 'thing.git');
  await execGit(dir, ['clone', '--bare', '--', upstream.path, origin], { write: true, throwOnError: true });
});
afterEach(async () => {
  await upstream.cleanup();
  await rm(dir, { recursive: true, force: true });
});

describe('Studio mirror host acceptance (fresh profile, local bare origin, fake forge)', () => {
  it('mirrors the repository and its issues in one run and records the run', async () => {
    vi.mocked(defaultLogger.warn).mockClear();
    const adapter = fakeAdapter();
    const host = createStudioMirrorHost(join(dir, 'userData'), join(dir, 'runtime'), { ports: ports(adapter), home });
    await pick(host.configFile);
    try {
      await host.start(); // takes the lease and runs what is due: on a fresh profile, every picked repo
      await host.idle();
    } finally {
      host.stop();
    }

    const paths = mirrorPaths(defaultMirrorRoot(home), repo);
    expect(await listRefs(paths.bare)).toEqual(await listRefs(origin));
    expect(await ndjsonIds(join(paths.meta, 'issues.ndjson'))).toEqual([1, 2]);
    expect(await ndjsonIds(join(paths.meta, 'comments.ndjson'))).toEqual(['issue1:c1', 'issue2:c2']);
    expect(adapter.listIssues).toHaveBeenCalledTimes(1);

    const manifest = await readManifest(paths.meta);
    expect(manifest?.account).toBe('octocat'); // who the adapter acts as, from the gh identity port
    const config = await loadMirrorConfig(host.configFile);
    expect(config.state['example.test/me/thing']).toMatchObject({ status: 'ok' });
    expect(defaultLogger.warn).not.toHaveBeenCalled();
  });

  it('still mirrors the refs when the forge feature has no adapter for the repo', async () => {
    const host = createStudioMirrorHost(join(dir, 'userData'), join(dir, 'runtime'), { ports: ports(null), home });
    await pick(host.configFile);
    try {
      await host.start();
      await host.idle();
    } finally {
      host.stop();
    }

    const paths = mirrorPaths(defaultMirrorRoot(home), repo);
    expect(await listRefs(paths.bare)).toEqual(await listRefs(origin));
    await expect(access(join(paths.meta, 'issues.ndjson'))).rejects.toThrow();
    expect((await loadMirrorConfig(host.configFile)).state['example.test/me/thing']).toMatchObject({ status: 'ok' });
  });
});
