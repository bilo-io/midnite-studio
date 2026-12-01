import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { defineFeatureMain, type FeatureMainContext } from '@midnite/studio-runtime';
import {
  CHANNELS,
  ForgeHostRequestSchema,
  type ForgeHostMirrorsStatus,
  type ForgeHostParsedUrl,
  type ForgeHostPicker,
  type ForgeHostRequest,
  type ForgeHostStatus,
  type GitOpResult,
} from '@midnite/studio-shared';

import { loadMirrorConfig, updateMirrorConfig, type MirrorConfig, type MirrorConfigRepo } from './mirror-config';
import { defaultMirrorRoot, isSafeRemoteUrl, mirrorKey, mirrorPaths } from './mirror-layout';
import { buildPickerRows, parseRepoUrl, type ReachableGroup } from './mirror-picker';

/** The repos a host can offer beyond `mirrors.json`: the ones it has open and the ones its accounts reach. */
export type MirrorCandidates = { open?: readonly MirrorConfigRepo[]; reachable?: readonly ReachableGroup[] };

/** What the composing app hands forge-host's main half. */
export type ForgeHostServices = {
  /** `mirrors.json` — the same file the app's mirror host schedules from. */
  configFile: string;
  /** Home, for the default mirror root (tests pass a temp dir). */
  home?: string;
  /** The picker's candidates. Absent: only the repos already in `mirrors.json` (plus add-by-URL). */
  candidates?: () => Promise<MirrorCandidates>;
  /** Told after a selection is saved, so the app's mirror host can run what became due. */
  onSelectionSaved?: () => void;
};

type Result = GitOpResult<unknown> | GitOpResult;

const ok = (value: unknown): Result => ({ ok: true, value });
const fail = (error: unknown): Result => ({ ok: false, kind: 'error', message: error instanceof Error ? error.message : String(error) });

/** Directories walked at most, so a huge mirror root cannot stall the dashboard: past it the size is a floor. */
const MAX_DIRS = 20_000;

/** Bytes under `root`, symlinks not followed; `null` when `root` does not exist. Unreadable entries count as zero. */
export async function directoryBytes(root: string): Promise<number | null> {
  try {
    if (!(await lstat(root)).isDirectory()) return null;
  } catch {
    return null;
  }
  let total = 0;
  let walked = 0;
  const stack = [root];
  while (stack.length > 0 && walked < MAX_DIRS) {
    const dir = stack.pop() as string;
    walked += 1;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) stack.push(path);
      else if (entry.isFile()) total += await lstat(path).then((s) => s.size, () => 0);
    }
  }
  return total;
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

async function status(services: ForgeHostServices): Promise<ForgeHostStatus> {
  let config: MirrorConfig | null = null;
  let error: string | undefined;
  try {
    config = await loadMirrorConfig(services.configFile);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const root = config?.root ?? defaultMirrorRoot(services.home);
  const mirrors: ForgeHostMirrorsStatus = config
    ? mirrorsStatus(config)
    : { selected: 0, ok: 0, degraded: 0, failed: 0, pending: 0, lastRunAt: null, interval: 'daily', error };
  return {
    // Themes B (the container supervisor) and D (runners) replace these rows with their own state.
    runtime: { state: 'not-set-up', theme: 'B' },
    forge: { state: 'not-set-up', theme: 'B' },
    runners: { state: 'not-set-up', theme: 'D' },
    mirrors,
    storage: { roots: [{ label: 'Mirrors', path: root, bytes: await directoryBytes(root) }] },
  };
}

async function picker(services: ForgeHostServices): Promise<ForgeHostPicker> {
  const config = await loadMirrorConfig(services.configFile);
  // A failed candidate listing still shows what is configured: the picker must never read as "nothing chosen".
  const candidates = await (services.candidates?.() ?? Promise.resolve<MirrorCandidates>({})).catch((): MirrorCandidates => ({}));
  return {
    rows: buildPickerRows({ config, open: candidates.open, reachable: candidates.reachable }),
    interval: config.interval,
    root: config.root ?? defaultMirrorRoot(services.home),
  };
}

function parseUrl(url: string): ForgeHostParsedUrl {
  const parsed = parseRepoUrl(url);
  if (!parsed.ok) return { row: null, reason: parsed.reason };
  return { row: { ...parsed.repo, key: mirrorKey(parsed.repo), source: 'added', selected: true, private: false }, reason: null };
}

async function saveSelection(services: ForgeHostServices, req: Extract<ForgeHostRequest, { op: 'saveSelection' }>): Promise<{ selected: number }> {
  // Every repo is re-checked against the layout's guards before it reaches the file (the wire only bounds sizes).
  const repos: MirrorConfigRepo[] = [];
  const seen = new Set<string>();
  for (const repo of req.repos) {
    const candidate = { ...repo, host: repo.host.toLowerCase() };
    if (!isSafeRemoteUrl(candidate.url)) throw new Error(`${mirrorKey(candidate)}: not a safe remote URL`);
    mirrorPaths('/', candidate); // throws on a host, owner or repo that cannot be a path segment
    const key = mirrorKey(candidate);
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
    // Run state survives for repos still chosen; a de-selected repo's entry goes.
    state: Object.fromEntries(Object.entries(config.state).filter(([key]) => seen.has(key))),
  }));
  services.onSelectionSaved?.();
  return { selected: saved.repos.length };
}

async function dispatch(services: ForgeHostServices, req: ForgeHostRequest): Promise<Result> {
  switch (req.op) {
    case 'status':
      return ok(await status(services));
    case 'picker':
      return ok(await picker(services));
    case 'parseUrl':
      return ok(parseUrl(req.url));
    case 'saveSelection':
      return ok(await saveSelection(services, req));
  }
}

/**
 * forge-host's app-facing main half (Phase 119 Theme C): the `forgeHost` channel the dashboard and the
 * mirror picker call. Never throws across the boundary — a bad payload or a failed read is `{ ok: false }`.
 */
export const forgeHostMain = defineFeatureMain<ForgeHostServices>({
  feature: 'forge',
  channels: [CHANNELS.forgeHost],
  register(ctx: FeatureMainContext, services) {
    ctx.ipc.handle(
      CHANNELS.forgeHost,
      ForgeHostRequestSchema,
      (req) => dispatch(services, req).catch(fail),
      (issue): Result => ({ ok: false, kind: 'error', message: `invalid request: ${issue}` }),
    );
  },
});
