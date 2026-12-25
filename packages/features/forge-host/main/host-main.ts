import { lstat, readdir } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';

import { defineFeatureMain, type FeatureMainContext } from '@midnite/studio-runtime';
import {
  CHANNELS,
  ForgeHostRequestSchema,
  type ForgeHostDrillResult,
  type ForgeHostDrillStatus,
  type ForgeHostForgeStatus,
  type ForgeHostImportResult,
  type ForgeHostMirrorBlastRadius,
  type ForgeHostMirrorDeleted,
  type ForgeHostMirrorsStatus,
  type ForgeHostCreatedUser,
  type ForgeHostExposureStatus,
  type ForgeHostParsedUrl,
  type ForgeHostRemoteRunnerSetup,
  type ForgeHostHostRunnerSetup,
  type ForgeHostHostRunnerStatus,
  type ForgeHostRun,
  type ForgeHostPicker,
  type ForgeHostRequest,
  type ForgeHostRunnerSandboxStatus,
  type ForgeHostRunnersStatus,
  type ForgeHostRuntimeStatus,
  type ForgeHostSettings,
  type ForgeHostStatus,
  type GitOpResult,
} from '@midnite/studio-shared';

import { failoverReplayMetadata, type FailoverTarget } from './failover-replay';
import { failoverIsLocalTarget, failoverRestoreToUrl } from './failover-restore';
import { loadMirrorConfig, updateMirrorConfig, type MirrorConfig, type MirrorConfigRepo } from './mirror-config';
import { isSafeRemoteUrl, mirrorKey, mirrorPaths } from './mirror-layout';
import { storageMirrorRoot } from './storage/storage-layout';
import { createStorageGuard, type StorageGuard } from './storage/storage-guard';
import { loadStorageLayout } from './storage/storage-settings';
import { storageCategoryStatuses, storagePausedReason } from './storage/storage-status';
import { inspectStorageVolume } from './storage/storage-volume';
import { createStorageMover, type StorageMover } from './storage/storage-move';
import { createStorageUsage } from './storage/storage-usage';
import { createContainerExec, type ContainerExec } from './container/exec-port';
import { listRefs } from './mirror-git';
import { lfsUsage } from './lfs/lfs-usage';
import { liveMirrorLease } from './mirror-lease';
import { buildPickerRows, parseRepoUrl, type ReachableGroup } from './mirror-picker';

/** The repos a host can offer beyond `mirrors.json`: the ones it has open and the ones its accounts reach. */
export type MirrorCandidates = { open?: readonly MirrorConfigRepo[]; reachable?: readonly ReachableGroup[] };

/** The runner supervisor's slice the host needs (Theme D); structural, so tests pass a fake. */
export type ForgeHostRunnersPort = {
  row(): Promise<ForgeHostRunnersStatus>;
  remove(id: number): Promise<GitOpResult>;
  /** Theme E: what the sandbox gives on this runtime and whether it is what is running; undefined while it is off. */
  sandboxStatus?(): Promise<ForgeHostRunnerSandboxStatus | undefined>;
  /** Theme E: a repo's recent runs, and a run's artefacts downloaded into quarantine. Optional so a fake may omit them. */
  runs?(owner: string, repo: string): Promise<GitOpResult<ForgeHostRun[]>>;
  downloadArtifacts?(owner: string, repo: string, runId: number): Promise<GitOpResult<{ dir: string; manifest: { files: readonly unknown[] }; skippedExpired: number }>>;
};

/**
 * The local forge, as the composing app supplies it (Phase 119 Theme B): the lifecycle over the Forgejo
 * supervisor, plus the mirror import. Absent in a host that runs no forge — its rows then read `not-set-up`.
 */
export type ForgeHostForgePort = {
  rows(): Promise<{ runtime: ForgeHostRuntimeStatus; forge: ForgeHostForgeStatus }>;
  start(): Promise<GitOpResult>;
  stop(): Promise<GitOpResult>;
  settings(): Promise<ForgeHostSettings>;
  saveSettings(settings: ForgeHostSettings): Promise<ForgeHostSettings>;
  importMirrors(keys?: readonly string[]): Promise<ForgeHostImportResult[]>;
  /** The reachability rows (Theme K), or undefined while the forge is loopback-only. Optional: a host without Theme K omits it. */
  exposure?(): Promise<ForgeHostExposureStatus | undefined>;
  /** Accounts for other people (Theme K.5). */
  createUser?(username: string, email: string): Promise<GitOpResult<ForgeHostCreatedUser>>;
  /** A one-repo runner token and the steps for another machine (Theme K.6). */
  remoteRunnerSetup?(owner: string, repo: string): Promise<GitOpResult<ForgeHostRemoteRunnerSetup>>;
  /** The host-mode macOS runner's dashboard section (Theme L). Optional: a host without Theme L omits it. */
  hostRunner?(): Promise<ForgeHostHostRunnerStatus | undefined>;
  /** Stages the host runner's generated files and returns the admin steps (Theme L); runs nothing privileged. */
  hostRunnerSetup?(): Promise<GitOpResult<ForgeHostHostRunnerSetup>>;
};

/** The restore drill's slice the host needs (Theme G, `createDrillHost`); structural, so tests pass a fake. */
export type ForgeHostDrillPort = {
  status(): Promise<ForgeHostDrillStatus>;
  run(): Promise<ForgeHostDrillResult[]>;
};

/**
 * Failover, as the composing app supplies it (Theme G): which forge adapter, acting as which account, can
 * write to a remote URL. `null`: no signed-in account for that host, or no adapter for its kind.
 */
export type ForgeHostFailoverPort = {
  resolveTarget(url: string): Promise<FailoverTarget | null>;
};

/** What the composing app hands forge-host's main half. */
export type ForgeHostServices = {
  /** `mirrors.json` — the same file the app's mirror host schedules from. */
  configFile: string;
  /** Home, for the default mirror root (tests pass a temp dir). */
  home?: string;
  /** The picker's candidates. Absent: only the repos already in `mirrors.json` (plus add-by-URL). */
  candidates?: () => Promise<MirrorCandidates>;
  /** The forge's runners (Theme D). Absent: the dashboard's runners row stays `not-set-up`. */
  runners?: ForgeHostRunnersPort;
  /** Told after a selection is saved, so the app's mirror host can run what became due. */
  onSelectionSaved?: () => void;
  forge?: ForgeHostForgePort;
  /** The shared scheduler's lease (`sharedMirrorFiles`): the dashboard names the app that holds it. */
  lockFile?: string;
  /** The restore drill (Theme G). Absent: the dashboard shows no drill row and `drillRun` says so. */
  drill?: ForgeHostDrillPort;
  /** Metadata re-creation onto a new remote (Theme G). Absent: `replayMetadata` says this app cannot. */
  failover?: ForgeHostFailoverPort;
  /** Resolves once this app's mirror run in flight has finished; a storage move waits for it (Theme J.4). */
  mirrorsIdle?: () => Promise<void>;
  /** The exec port for `df`/`diskutil` (Theme J.2); the real one when absent. */
  exec?: ContainerExec;
  /** Theme J's storage guard (offline volumes, low space); built from `home` when absent. */
  storage?: Pick<StorageGuard, 'state'>;
};

type Result = GitOpResult<unknown> | GitOpResult;

const ok = (value: unknown): Result => ({ ok: true, value });
const fail = (error: unknown): Result => ({ ok: false, kind: 'error', message: error instanceof Error ? error.message : String(error) });

const noForge = (): Result => ({ ok: false, kind: 'error', message: 'This app runs no local forge.' });

/** Directories and entries looked at, at most, so a huge mirror root cannot stall the dashboard. */
const MAX_DIRS = 20_000;
const MAX_ENTRIES = 200_000;

export type DirectorySize = { bytes: number; truncated: boolean };

/**
 * Bytes under `root`, symlinks not followed; `null` when `root` does not exist. Unreadable entries count
 * as zero. Past the caps the walk stops and `truncated` says the number is a floor.
 */
export async function directoryBytes(root: string): Promise<DirectorySize | null> {
  try {
    if (!(await lstat(root)).isDirectory()) return null;
  } catch {
    return null;
  }
  let bytes = 0;
  let dirs = 0;
  let entries = 0;
  const stack = [root];
  while (stack.length > 0) {
    if (dirs >= MAX_DIRS || entries >= MAX_ENTRIES) return { bytes, truncated: true };
    const dir = stack.pop() as string;
    dirs += 1;
    let list;
    try {
      list = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries += list.length;
    const files: string[] = [];
    for (const entry of list) {
      if (entry.isDirectory()) stack.push(join(dir, entry.name));
      else if (entry.isFile()) files.push(join(dir, entry.name));
    }
    // One directory's files at once: a bare repo's `objects/xx` folders hold many small files.
    const sizes = await Promise.all(files.map((path) => lstat(path).then((st) => st.size, () => 0)));
    for (const size of sizes) bytes += size;
  }
  return { bytes, truncated: false };
}

/** The dashboard's mirrors row from a config: counts by last outcome, and the newest run. */
export function mirrorsStatus(config: MirrorConfig): ForgeHostMirrorsStatus {
  const counts = { ok: 0, degraded: 0, failed: 0, pending: 0 };
  let lastRunAt: string | null = null;
  for (const repo of config.repos) {
    const entry = config.state[mirrorKey(repo)];
    if (entry === undefined) {
      counts.pending += 1;
      continue;
    }
    counts[entry.status] += 1;
    if (lastRunAt === null || entry.at > lastRunAt) lastRunAt = entry.at;
  }
  return { selected: config.repos.length, ...counts, lastRunAt, interval: config.interval };
}

async function scheduledBy(services: ForgeHostServices): Promise<{ scheduledBy?: string | null }> {
  if (services.lockFile === undefined) return {};
  return { scheduledBy: (await liveMirrorLease({ lockFile: services.lockFile }).catch(() => null))?.owner ?? null };
}

async function status(services: ForgeHostServices): Promise<ForgeHostStatus> {
  let config: MirrorConfig | null = null;
  let error: string | undefined;
  try {
    config = await loadMirrorConfig(services.configFile);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const root = storageMirrorRoot(config?.root, await loadStorageLayout({ home: services.home }));
  // A failed row read is an error on the forge row, never a failed dashboard.
  const forgeRows = services.forge
    ? await services.forge.rows().catch((e: unknown) => ({
        runtime: { state: 'not-set-up', theme: 'B' } as const,
        forge: { state: 'error', message: e instanceof Error ? e.message : String(e), retryAt: null } as const,
      }))
    : ({ runtime: { state: 'not-set-up', theme: 'B' }, forge: { state: 'not-set-up', theme: 'B' } } as const);
  const mirrors: ForgeHostMirrorsStatus = {
    ...(config ? mirrorsStatus(config) : { selected: 0, ok: 0, degraded: 0, failed: 0, pending: 0, lastRunAt: null, interval: 'daily' as const, error }),
    ...(await scheduledBy(services)),
  };
  // Phase 119 Theme I: LFS usage and caps, only when a repo uses LFS or a cap is set.
  const limits = (await Promise.resolve().then(() => services.forge?.settings()).catch(() => undefined))?.lfs;
  const lfs = await lfsUsage({ root, repos: config?.repos ?? [], maxFileBytes: limits?.maxFileBytes, maxRepoBytes: limits?.maxRepoBytes }).catch(() => undefined);
  return {
    runtime: forgeRows.runtime,
    forge: forgeRows.forge,
    runners: services.runners ? await services.runners.row() : { state: 'not-set-up', theme: 'D' },
    ...(await Promise.resolve().then(() => services.runners?.sandboxStatus?.()).then((runnerSandbox) => (runnerSandbox ? { runnerSandbox } : {}), () => ({}))),
    mirrors,
    ...(await Promise.resolve().then(() => services.forge?.exposure?.()).then((exposure) => (exposure ? { exposure } : {}), () => ({}))),
    ...(services.drill ? await services.drill.status().then((drill) => ({ drill }), () => ({})) : {}),
    ...(await Promise.resolve().then(() => services.forge?.hostRunner?.()).then((hostRunner) => (hostRunner ? { hostRunner } : {}), () => ({}))),
    storage: { roots: [{ label: 'Mirrors', path: root, ...((await directoryBytes(root)) ?? { bytes: null, truncated: false }) }], ...(await storageRows(services)) },
    ...(lfs ? { lfs } : {}),
  };
}

/** `storage-usage.json` beside `mirrors.json`, as `drill.json` is (Theme J.5). */
const usages = new WeakMap<ForgeHostServices, ReturnType<typeof createStorageUsage>>();
function usageFor(services: ForgeHostServices): ReturnType<typeof createStorageUsage> {
  let usage = usages.get(services);
  if (!usage) {
    usage = createStorageUsage({ file: join(dirname(services.configFile), 'storage-usage.json') });
    usages.set(services, usage);
  }
  return usage;
}

/** One mover per registered host, so "a move is already running" holds within the app (Theme J.4). */
const movers = new WeakMap<ForgeHostServices, StorageMover>();
function moverFor(services: ForgeHostServices): StorageMover {
  let mover = movers.get(services);
  if (!mover) {
    const forge = services.forge;
    mover = createStorageMover({
      home: services.home,
      configFile: services.configFile,
      exec: services.exec ?? createContainerExec(),
      ...(forge
        ? {
            forge: {
              running: async () => (await forge.rows()).forge.state === 'running',
              stop: () => forge.stop(),
              start: () => forge.start(),
            },
          }
        : {}),
      ...(services.mirrorsIdle ? { mirrorsIdle: services.mirrorsIdle } : {}),
    });
    movers.set(services, mover);
  }
  return mover;
}

/** Theme J's rows: per category, and why mirrors are paused. A failed read leaves them out, never the dashboard. */
async function storageRows(services: ForgeHostServices): Promise<Pick<ForgeHostStatus['storage'], 'categories' | 'paused'>> {
  try {
    const state = await (services.storage ?? createStorageGuard({ home: services.home })).state();
    const paused = storagePausedReason(state);
    const usage = usageFor(services);
    let rows = await storageCategoryStatuses(state, { sizeOf: directoryBytes });
    // Growth (J.5): one sample per category at most every six hours, compared with the oldest of the last week.
    const growth = await usage.observe(Object.fromEntries(rows.map((r) => [r.category, r.online ? r.bytes : null]))).catch(() => null);
    if (growth) rows = rows.map((r) => ({ ...r, growthBytes: growth[r.category] }));
    return { categories: rows, ...(paused ? { paused } : {}) };
  } catch {
    return {};
  }
}

async function picker(services: ForgeHostServices): Promise<ForgeHostPicker> {
  const config = await loadMirrorConfig(services.configFile);
  // A failed candidate listing still shows what is configured: the picker must never read as "nothing chosen".
  const candidates = await (services.candidates?.() ?? Promise.resolve<MirrorCandidates>({})).catch((): MirrorCandidates => ({}));
  const root = storageMirrorRoot(config.root, await loadStorageLayout({ home: services.home }));
  const rows = buildPickerRows({ config, open: candidates.open, reachable: candidates.reachable });
  // Which rows already have a mirror on disk — those can be deleted. Rows are pickable, so the paths are safe.
  const onDisk = await Promise.all(rows.map((row) => exists(mirrorPaths(root, row).bare)));
  return { rows: rows.map((row, i) => ({ ...row, onDisk: onDisk[i] as boolean, ...(config.state[row.key] ? { state: config.state[row.key] } : {}) })), interval: config.interval, root };
}

const exists = (path: string): Promise<boolean> => lstat(path).then((st) => st.isDirectory(), () => false);

/** A picker key (`host/owner/repo`) back into a repo; the segments are re-checked by `mirrorPaths`. */
function repoOfKey(key: string): { host: string; owner: string; repo: string } {
  const parts = key.split('/');
  if (parts.length !== 3 || parts.some((p) => p === '')) throw new Error(`${key}: not a mirror key`);
  const [host, owner, repo] = parts as [string, string, string];
  return { host: host.toLowerCase(), owner, repo };
}

async function mirrorTarget(services: ForgeHostServices, key: string) {
  const config = await loadMirrorConfig(services.configFile);
  const root = storageMirrorRoot(config.root, await loadStorageLayout({ home: services.home }));
  const repo = repoOfKey(key);
  return { root, repo, key: mirrorKey(repo), paths: mirrorPaths(root, repo) }; // throws on an unsafe segment
}

async function mirrorBlastRadius(services: ForgeHostServices, rawKey: string): Promise<ForgeHostMirrorBlastRadius> {
  const { key, paths } = await mirrorTarget(services, rawKey);
  if (!(await exists(paths.bare))) return { key, exists: false, refs: 0, bytes: 0 };
  const refs = Object.keys(await listRefs(paths.bare).catch(() => ({}))).length;
  const [bare, meta] = await Promise.all([directoryBytes(paths.bare), directoryBytes(paths.meta)]);
  return { key, exists: true, refs, bytes: (bare?.bytes ?? 0) + (meta?.bytes ?? 0) };
}

/**
 * Delete a mirror: de-select it first (through the file's one writer, so the scheduler records nothing more
 * for it and a run finishing later is dropped), then move its bare repo and its metadata to the Trash —
 * never `rm`, so a mistaken delete is one Finder "Put Back" away. A run of that repo already in flight (in this
 * app or the lease holder) is not aborted: its outcome is dropped because the repo is no longer selected, and at
 * worst a clone finishing after the delete leaves a fresh, unscheduled mirror, which Delete removes again.
 */
async function deleteMirror(services: ForgeHostServices, ctx: FeatureMainContext, rawKey: string): Promise<ForgeHostMirrorDeleted> {
  const { key, paths } = await mirrorTarget(services, rawKey);
  const saved = await updateMirrorConfig(services.configFile, (config) => ({
    ...config,
    repos: config.repos.filter((r) => mirrorKey({ ...r, host: r.host.toLowerCase() }) !== key),
    state: Object.fromEntries(Object.entries(config.state).filter(([k]) => normalisedKey(k) !== key)),
  }));
  let trashed = 0;
  for (const path of [paths.bare, paths.meta]) {
    if (!(await exists(path))) continue;
    await ctx.trashItem(path);
    trashed += 1;
  }
  services.onSelectionSaved?.();
  return { key, trashed, selected: saved.repos.length };
}

/** The mirror's bare repo for a key, or why a restore cannot start from it. */
async function restoreSource(services: ForgeHostServices, rawKey: string): Promise<{ key: string; paths: ReturnType<typeof mirrorPaths> } | string> {
  const { key, paths } = await mirrorTarget(services, rawKey);
  return (await exists(paths.bare)) ? { key, paths } : `There is no mirror of ${key} on disk to restore from.`;
}

/**
 * Create the empty, private repository a restore goes into (Theme G), through the forge adapter for the URL's host.
 * The answer is why it could not, or `null` once it exists. A local path is never created: git makes no repository
 * on a push, and `--mirror` into a path needs a bare repo the user chose.
 */
async function createRestoreRepo(services: ForgeHostServices, key: string, url: string): Promise<string | null> {
  // Checked before anything is created, so a URL the push would refuse never leaves an empty repo behind.
  if (!isSafeRemoteUrl(url)) return 'That is not a remote URL this app will push to.';
  if (failoverIsLocalTarget(url)) return 'A path on this Mac is not created here: run `git init --bare` there first.';
  if (!services.failover) return 'Creating the repository is not available in this app. Create it on the host, then restore.';
  const target = await services.failover.resolveTarget(url);
  if (!target) return 'No signed-in account can write to that host. Add its account in Studio first, or create the repository by hand.';
  if (!target.adapter.createRepo) return `This app cannot create a repository on ${target.forge.host}. Create it there (empty, no README), then restore.`;
  const made = await target.adapter.createRepo(target.forge, { private: true, description: `Restored from a Midnite Git mirror of ${key}.` });
  // A repository that already exists is fine to try: the restore's emptiness check decides whether it is used.
  if (made.ok || /already exists/i.test(made.error ?? '')) return null;
  return `Could not create ${target.forge.owner}/${target.forge.repo}: ${made.error ?? 'the host refused'}`;
}

async function restoreMirrorOp(services: ForgeHostServices, req: Extract<ForgeHostRequest, { op: 'restoreMirror' }>): Promise<Result> {
  const source = await restoreSource(services, req.key);
  if (typeof source === 'string') return fail(source);
  if (req.target.kind === 'url') {
    const { url } = req.target;
    let created = false;
    if (req.target.create) {
      const made = await createRestoreRepo(services, source.key, url);
      if (made) return fail(made);
      created = true;
    }
    const done = await failoverRestoreToUrl({ key: source.key, bare: source.paths.bare, url });
    if (done.ok) return ok(done.value);
    return fail(created ? `The repository was created, but the restore failed: ${done.message}` : done.message);
  }
  if (!services.forge) return noForge();
  const [imported] = await services.forge.importMirrors([source.key]);
  if (!imported) return fail(`${source.key} is not selected for mirroring, so it cannot be imported.`);
  if (!imported.ok) return fail(imported.detail);
  const refs = Object.keys(await listRefs(source.paths.bare)).filter((r) => r.startsWith('refs/heads/') || r.startsWith('refs/tags/')).length;
  return ok({ key: source.key, target: imported.detail, mode: 'heads-tags', refs });
}

async function replayMetadataOp(services: ForgeHostServices, req: Extract<ForgeHostRequest, { op: 'replayMetadata' }>): Promise<Result> {
  if (!services.failover) return fail('Re-creating metadata is not available in this app. Use Midnite Studio.');
  const { key, paths } = await mirrorTarget(services, req.key);
  const target = await services.failover.resolveTarget(req.targetUrl);
  if (!target) return fail('No signed-in account can write to that host. Add its account in Studio first.');
  return ok(await failoverReplayMetadata({ key, metaDir: paths.meta, target }));
}

function parseUrl(url: string): ForgeHostParsedUrl {
  const parsed = parseRepoUrl(url);
  if (!parsed.ok) return { row: null, reason: parsed.reason };
  return { row: { ...parsed.repo, key: mirrorKey(parsed.repo), source: 'added', selected: true, private: false }, reason: null };
}

/** `mirrorKey` with the host lowercased, so a key written before hosts were normalised still matches. */
function normalisedKey(key: string): string {
  const slash = key.indexOf('/');
  return slash < 0 ? key.toLowerCase() : key.slice(0, slash).toLowerCase() + key.slice(slash);
}

async function saveSelection(services: ForgeHostServices, req: Extract<ForgeHostRequest, { op: 'saveSelection' }>): Promise<{ selected: number }> {
  // Every repo is re-checked before it reaches the file (the wire only bounds sizes): its segments must be
  // path-safe, its URL a safe remote, and the URL must name that same repo — so a payload cannot file one
  // remote (a local path, another host) under an unrelated key. A URL `parseRepoUrl` cannot read (a nested
  // GitLab group, a hand-edited entry) is accepted only when it is a row the picker itself offers.
  const repos: MirrorConfigRepo[] = [];
  const seen = new Set<string>();
  let offered: Map<string, string> | null = null;
  for (const repo of req.repos) {
    const candidate = { ...repo, host: repo.host.toLowerCase() };
    const key = mirrorKey(candidate);
    if (!isSafeRemoteUrl(candidate.url)) throw new Error(`${key}: not a safe remote URL`);
    mirrorPaths('/', candidate); // throws on a host, owner or repo that cannot be a path segment
    const parsed = parseRepoUrl(candidate.url);
    if (!parsed.ok || mirrorKey(parsed.repo) !== key) {
      offered ??= new Map((await picker(services)).rows.map((row) => [row.key, row.url]));
      if (offered.get(key) !== candidate.url) throw new Error(`${key}: the URL does not name this repository`);
    }
    if (seen.has(key)) continue;
    seen.add(key);
    repos.push(candidate);
  }
  // `updateMirrorConfig` is the file's one serialised writer, shared with the mirror host's run records.
  const saved = await updateMirrorConfig(services.configFile, (config) => ({
    ...config,
    repos,
    picked: true,
    interval: req.interval ?? config.interval,
    // Run state survives for repos still chosen (keys normalised like the repos); a de-selected repo's entry goes.
    state: Object.fromEntries(
      Object.entries(config.state)
        .map(([key, entry]) => [normalisedKey(key), entry] as const)
        .filter(([key]) => seen.has(key)),
    ),
  }));
  services.onSelectionSaved?.();
  return { selected: saved.repos.length };
}

/** The supervisor's result carries the whole manifest; the wire gets the folder and a count. */
async function downloadArtifactsOp(services: ForgeHostServices, owner: string, repo: string, runId: number): Promise<Result> {
  if (!services.runners?.downloadArtifacts) return fail('Runners are not set up in this build.');
  const r = await services.runners.downloadArtifacts(owner, repo, runId);
  return r.ok ? ok({ dir: r.value.dir, files: r.value.manifest.files.length, skippedExpired: r.value.skippedExpired }) : r;
}

async function dispatch(services: ForgeHostServices, ctx: FeatureMainContext, req: ForgeHostRequest): Promise<Result> {
  switch (req.op) {
    case 'status':
      return ok(await status(services));
    case 'picker':
      return ok(await picker(services));
    case 'removeRunner':
      return services.runners ? services.runners.remove(req.id) : fail('Runners are not set up in this build.');
    case 'parseUrl':
      return ok(parseUrl(req.url));
    case 'saveSelection':
      return ok(await saveSelection(services, req));
    case 'forgeStart':
      return services.forge ? services.forge.start() : noForge();
    case 'forgeStop':
      return services.forge ? services.forge.stop() : noForge();
    case 'settings':
      return services.forge ? ok(await services.forge.settings()) : noForge();
    case 'saveSettings':
      return services.forge ? ok(await services.forge.saveSettings(req.settings)) : noForge();
    case 'importMirrors':
      return services.forge ? ok({ results: await services.forge.importMirrors(req.keys) }) : noForge();
    case 'mirrorBlastRadius':
      return ok(await mirrorBlastRadius(services, req.key));
    case 'deleteMirror':
      return ok(await deleteMirror(services, ctx, req.key));
    case 'storageInspect':
      if (!isAbsolute(req.path)) return fail('Choose an absolute folder.');
      return ok(await inspectStorageVolume(req.path, { exec: services.exec ?? createContainerExec(), ...(req.category ? { category: req.category } : {}) }));
    case 'storageMovePlan':
      return ok(await moverFor(services).plan(req.root));
    case 'storageMove':
      return ok(await moverFor(services).move(req.root));
    case 'storageMoveClear':
      await moverFor(services).clear();
      return ok(undefined);
    case 'drillRun':
      return services.drill ? ok({ results: await services.drill.run() }) : fail('The restore drill is not available in this app.');
    case 'restoreMirror':
      return restoreMirrorOp(services, req);
    case 'replayMetadata':
      return replayMetadataOp(services, req);
    case 'createForgeUser':
      return services.forge?.createUser ? services.forge.createUser(req.username, req.email) : noForge();
    case 'runs':
      return services.runners?.runs ? services.runners.runs(req.owner, req.repo) : fail('Runners are not set up in this build.');
    case 'downloadArtifacts':
      return downloadArtifactsOp(services, req.owner, req.repo, req.runId);
    case 'hostRunnerSetup':
      return services.forge?.hostRunnerSetup ? services.forge.hostRunnerSetup() : noForge();
    case 'remoteRunnerSetup':
      return services.forge?.remoteRunnerSetup ? services.forge.remoteRunnerSetup(req.owner, req.repo) : noForge();
  }
}

/**
 * forge-host's app-facing main half (Phase 119 Theme C): the `forgeHost` channel the dashboard and the
 * mirror picker call. Never throws across the boundary — a bad payload or a failed read is `{ ok: false }`.
 */
export const forgeHostMain = defineFeatureMain<ForgeHostServices>({
  feature: 'git-host',
  channels: [CHANNELS.forgeHost],
  register(ctx: FeatureMainContext, services) {
    ctx.ipc.handle(
      CHANNELS.forgeHost,
      ForgeHostRequestSchema,
      (req) => dispatch(services, ctx, req).catch(fail),
      (issue): Result => ({ ok: false, kind: 'error', message: `invalid request: ${issue}` }),
    );
  },
});
