import { z } from 'zod';

/**
 * Midnite Git's host contract (Phase 119 Theme C): the dashboard's status and the mirror picker, over one
 * channel (`CHANNELS.forgeHost`) with an `op` union. The forge-host feature's main half answers it; the
 * paths and the safe-segment rules stay in main, which re-validates every repo before it writes
 * `mirrors.json`, so the wire only bounds sizes.
 */

export const FORGE_HOST_MIRROR_INTERVALS = ['hourly', 'daily', 'weekly', 'manual'] as const;
export const ForgeHostMirrorIntervalSchema = z.enum(FORGE_HOST_MIRROR_INTERVALS);
export type ForgeHostMirrorInterval = z.infer<typeof ForgeHostMirrorIntervalSchema>;

/** One repo as `mirrors.json` lists it. */
export const ForgeHostMirrorRepoSchema = z.object({
  host: z.string().min(1).max(253),
  owner: z.string().min(1).max(200),
  repo: z.string().min(1).max(200),
  url: z.string().min(1).max(2048),
});
export type ForgeHostMirrorRepo = z.infer<typeof ForgeHostMirrorRepoSchema>;

/** One picker row: a candidate repo, where it came from, and whether it is chosen. */
export const ForgeHostPickerRowSchema = ForgeHostMirrorRepoSchema.extend({
  key: z.string(),
  source: z.enum(['open', 'reachable', 'added']),
  selected: z.boolean(),
  private: z.boolean(),
  /** A mirror of it is on disk (it can be deleted). Absent from older hosts. */
  onDisk: z.boolean().optional(),
  /** How the last refresh of this mirror went (`mirrors.json` `state`); absent: never refreshed. */
  state: z.object({ at: z.string(), status: z.enum(['ok', 'degraded', 'failed']), reason: z.string().optional() }).optional(),
});
export type ForgeHostPickerRow = z.infer<typeof ForgeHostPickerRowSchema>;

export const ForgeHostPickerSchema = z.object({
  rows: z.array(ForgeHostPickerRowSchema),
  interval: ForgeHostMirrorIntervalSchema,
  /** The mirror root on disk, for the view to name. */
  root: z.string(),
});
export type ForgeHostPicker = z.infer<typeof ForgeHostPickerSchema>;

/**
 * A dashboard row whose theme has not landed in this build. Theme B (runtime, forge) and Theme D (runners)
 * add their own `state` variants to the unions below; the row keys stay.
 */
const NotSetUpSchema = z.object({ state: z.literal('not-set-up'), theme: z.enum(['B', 'D']) });

/**
 * When the local forge starts (Phase 119 Theme B, `Settings ▸ Midnite Git`): `always` starts it on launch and
 * leaves it running after quit; `while-open` starts it on launch and stops it on quit; `manual` starts it only
 * from the dashboard (and still stops it on quit).
 */
export const FORGE_HOST_START_MODES = ['always', 'while-open', 'manual'] as const;
export const ForgeHostStartModeSchema = z.enum(FORGE_HOST_START_MODES);
export type ForgeHostStartMode = z.infer<typeof ForgeHostStartModeSchema>;

/** How often the restore drill proves every mirror still opens (Phase 119 Theme G). Monthly unless the user says otherwise. */
export const FORGE_HOST_DRILL_CADENCES = ['weekly', 'monthly', 'off'] as const;
export const ForgeHostDrillCadenceSchema = z.enum(FORGE_HOST_DRILL_CADENCES);
export type ForgeHostDrillCadence = z.infer<typeof ForgeHostDrillCadenceSchema>;

/** The storage categories that live under the storage root (Phase 119 Theme J). */
export const STORAGE_CATEGORIES = ['mirrors', 'forge', 'lfs', 'runner'] as const;
export const StorageCategorySchema = z.enum(STORAGE_CATEGORIES);
export type StorageCategory = z.infer<typeof StorageCategorySchema>;

const storageAbsolutePath = z.string().min(1).max(1024).refine((p) => p.startsWith('/') && !p.split('/').includes('..'), {
  message: 'must be an absolute path without ..',
});

/**
 * Where Midnite Git keeps its data (Phase 119 Theme J). Absent, or `root` absent: `~/Midnite/Git`, exactly the
 * paths every install used before. A category with its own volume overrides `<root>/<category>`.
 */
export const StorageSettingsSchema = z.object({
  root: storageAbsolutePath.optional(),
  volumes: z.partialRecord(StorageCategorySchema, storageAbsolutePath).optional(),
  /**
   * Space watch (Theme J.5): below this many free bytes on a category's volume, mirrors pause and new LFS uploads
   * are refused. Absent: no threshold (nothing pauses), as before this theme.
   */
  minFreeBytes: z.number().int().positive().optional(),
  /**
   * A move between drives is running (Theme J.4): every writer in either app pauses until it ends. `pid` is the
   * process running it, so a marker left by a crash can be cleared once that process is gone.
   */
  moving: z.object({ to: storageAbsolutePath, startedAt: z.string(), pid: z.number().int().positive() }).optional(),
});
export type StorageSettings = z.infer<typeof StorageSettingsSchema>;

/** Midnite Git's host settings, shared by Studio and the git app (one forge per Mac). Later themes add fields. */
/**
 * Git LFS limits (Phase 119 Theme I). There is no quota by default: an absent or null cap means unlimited. The
 * per-file cap is Forgejo's `LFS_MAX_FILE_SIZE` (applied when the forge next starts); the per-repo cap is checked by
 * Midnite Git before it pushes a repo's LFS content to the forge.
 */
export const ForgeHostLfsLimitsSchema = z.object({
  maxFileBytes: z.number().int().positive().nullable().optional(),
  maxRepoBytes: z.number().int().positive().nullable().optional(),
});
export type ForgeHostLfsLimits = z.infer<typeof ForgeHostLfsLimitsSchema>;

/**
 * Reaching the forge from other machines (Phase 119 Theme K). Off by default: the forge listens on 127.0.0.1
 * only. `tailscale` puts it on the tailnet over HTTPS through `tailscale serve`; `lan` binds the chosen
 * interface address with TLS from a locally generated CA. There is no plain HTTP off this Mac in either mode.
 */
export const FORGE_HOST_EXPOSURE_MODES = ['off', 'tailscale', 'lan'] as const;
export const ForgeHostExposureModeSchema = z.enum(FORGE_HOST_EXPOSURE_MODES);
export type ForgeHostExposureMode = z.infer<typeof ForgeHostExposureModeSchema>;

export const ForgeHostExposureSchema = z.object({
  mode: ForgeHostExposureModeSchema,
  /** LAN mode: the IPv4 address of the interface to bind (never `0.0.0.0`). */
  lanAddress: z.string().optional(),
  /** Git over SSH on a non-22 port beside HTTPS (Theme K.4). Absent reads as on while exposure is on; `false` opts out. Never applies when off. */
  ssh: z.boolean().optional(),
});
export type ForgeHostExposure = z.infer<typeof ForgeHostExposureSchema>;

/**
 * The sandboxed runner's egress allowlist (Phase 119 Theme E). Every sandboxed job may reach these hosts through
 * the egress proxy, plus the local forge on its own port. A leading `.` allows a domain and all its subdomains
 * (Squid's `dstdomain` form).
 */
/**
 * The `runs-on` label only a repo's own sandboxed runner serves (Theme E, per-repo egress): a job that needs its
 * repo's extra hosts asks for `[ubuntu-latest, midnite-egress]` and lands on that runner, never the shared one.
 */
export const FORGE_HOST_EGRESS_RUNNER_LABEL = 'midnite-egress';

export const FORGE_HOST_EGRESS_DEFAULT_HOSTS: readonly string[] = [
  'registry.npmjs.org',
  'registry.yarnpkg.com',
  'github.com',
  'codeload.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'proxy.golang.org',
  'sum.golang.org',
  'pypi.org',
  'files.pythonhosted.org',
  'data.forgejo.org',
  'code.forgejo.org',
  'registry-1.docker.io',
  'auth.docker.io',
  'production.cloudflare.docker.com',
];

const EGRESS_LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const EGRESS_HOST = new RegExp(`^\\.?(?=.{1,253}$)${EGRESS_LABEL}(?:\\.${EGRESS_LABEL})+$`);

const EGRESS_PRIVATE_TLDS = new Set(['local', 'localhost', 'internal', 'lan', 'home', 'arpa', 'test', 'invalid', 'localdomain', 'intranet', 'corp']);
const EGRESS_IP_DNS = ['nip.io', 'sslip.io', 'xip.io', 'traefik.me', 'localtest.me', 'lvh.me'];
/** Public suffixes with open sign-up. Not the whole Public Suffix List: the common ones, for the `.domain` form only. */
const EGRESS_SHARED_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'com.au', 'net.au', 'co.nz', 'co.za', 'co.jp', 'com.br', 'com.cn',
  'github.io', 'githubusercontent.com', 'gitlab.io', 'amazonaws.com', 's3.amazonaws.com', 'cloudfront.net',
  'herokuapp.com', 'azurewebsites.net', 'blob.core.windows.net', 'appspot.com', 'googleusercontent.com',
  'firebaseapp.com', 'web.app', 'vercel.app', 'netlify.app', 'pages.dev', 'workers.dev', 'ngrok.io',
  'ngrok-free.app', 'glitch.me', 'repl.co', 'onrender.com', 'fly.dev', 'readthedocs.io',
]);

/**
 * An egress allowlist entry, in its stored form: a lower-case DNS name with at least two labels, or `.domain`
 * for that domain and its subdomains. Not allowed: IP addresses (the last label is all digits), `*` wildcards,
 * ports, schemes, paths, whitespace. Because only `[a-z0-9.-]` passes, an entry cannot change the meaning of
 * the generated `squid.conf` line it goes into. Also refused: private names (`.local`, `.internal`, …),
 * wildcard-IP DNS services (`nip.io`), and the `.domain` form over a shared suffix (`.github.io`, `.co.uk`).
 */
export function forgeHostEgressHostValid(host: string): boolean {
  if (!EGRESS_HOST.test(host)) return false;
  const bare = host.startsWith('.') ? host.slice(1) : host;
  const last = bare.slice(bare.lastIndexOf('.') + 1);
  if (/^\d+$/.test(last)) return false;
  // Names that resolve inside this Mac, the runtime VM or the LAN: a job must not reach them by name.
  if (EGRESS_PRIVATE_TLDS.has(last)) return false;
  // Wildcard-DNS services that map a name to any IP (10.0.0.1.nip.io): an IP literal in disguise.
  if (EGRESS_IP_DNS.some((d) => bare === d || bare.endsWith(`.${d}`))) return false;
  // `.domain` over a suffix anyone can register under opens every tenant of it.
  if (host.startsWith('.') && EGRESS_SHARED_SUFFIXES.has(bare)) return false;
  return true;
}

/** A Forgejo repo as `owner/name`. Neither half may be `.` or `..`, and neither may start with a `.` or `-`. */
const EGRESS_REPO = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/;

/** Hosts across every repo, normalised on the main thread at each runner start. */
export const FORGE_HOST_EGRESS_MAX_HOSTS = 500;
/** Repos with their own hosts. */
export const FORGE_HOST_EGRESS_MAX_REPOS = 200;

/**
 * One repo's extra egress hosts (Theme E). The repo gets its own runner, registered on that repo alone, whose jobs
 * carry the repo's proxy credential: only that repo's jobs reach these hosts. Removing the entry removes them.
 */
export const ForgeHostRepoEgressSchema = z.object({
  repo: z.string().regex(EGRESS_REPO, 'expected owner/name'),
  hosts: z.array(z.string().max(254).refine(forgeHostEgressHostValid, 'not a host name')).max(100),
});
export type ForgeHostRepoEgress = z.infer<typeof ForgeHostRepoEgressSchema>;

/**
 * The host runner (Phase 119 Theme L): the repositories whose macOS jobs may run directly on this Mac, as the
 * dedicated non-admin account, and the per-job wall clock. Absent or an empty list: no host jobs at all.
 */
export const FORGE_HOST_RUNNER_MAX_TRUSTED = 50;
/** `user@host` for the remote Mac (Theme L.6): a login name and a host name or address, nothing a shell would read. */
export const FORGE_HOST_REMOTE_MAC = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}@[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/;
export const ForgeHostHostRunnerSettingsSchema = z.object({
  trustedRepos: z.array(z.string().regex(EGRESS_REPO, 'expected owner/name')).max(FORGE_HOST_RUNNER_MAX_TRUSTED),
  timeoutMinutes: z.number().int().min(1).max(360).optional(),
  /**
   * Theme L.6: the Mac the host runner lives on, as `user@host` over SSH (key-based, set up by the administrator),
   * reached through Theme K's exposure. Absent: this Mac, as before.
   */
  remoteMac: z.string().regex(FORGE_HOST_REMOTE_MAC, 'expected user@host').optional(),
});
export type ForgeHostHostRunnerSettings = z.infer<typeof ForgeHostHostRunnerSettingsSchema>;

/**
 * The sandboxed runner's per-job caps (Theme E), each optional: an absent field takes the default (2 cores, 4 GB,
 * 60 minutes, 20 GB workspace, one job at a time). The bounds keep a typo from starving or flooding the runtime VM.
 */
export const FORGE_HOST_RUNNER_CAP_BOUNDS = {
  cpus: { min: 1, max: 16 },
  memoryMb: { min: 512, max: 65_536 },
  timeoutMinutes: { min: 1, max: 360 },
  diskMb: { min: 1024, max: 1_048_576 },
  capacity: { min: 1, max: 8 },
} as const;
const capField = (b: { min: number; max: number }) => z.number().int().min(b.min).max(b.max).optional();
export const ForgeHostRunnerCapsSchema = z.object({
  cpus: capField(FORGE_HOST_RUNNER_CAP_BOUNDS.cpus),
  memoryMb: capField(FORGE_HOST_RUNNER_CAP_BOUNDS.memoryMb),
  timeoutMinutes: capField(FORGE_HOST_RUNNER_CAP_BOUNDS.timeoutMinutes),
  diskMb: capField(FORGE_HOST_RUNNER_CAP_BOUNDS.diskMb),
  capacity: capField(FORGE_HOST_RUNNER_CAP_BOUNDS.capacity),
});
export type ForgeHostRunnerCaps = z.infer<typeof ForgeHostRunnerCapsSchema>;

/**
 * The sandboxed runner's opt-in job hardening (Theme E), each field absent by default because each one breaks
 * workflows that run today (the reasons are in `runner-sandbox.ts` and `docs/MIDNITE_GIT.md`):
 *
 *  - `jobUid`: run every job (and its `services:`) as this user and group id instead of the image's own user
 *    (root on the pinned images);
 *  - `workspaceTmpfsMb`: hold every job's workspace in a RAM-backed tmpfs of this size, which is then a hard cap
 *    on it. The RAM comes on top of the memory cap.
 *
 * A read-only root filesystem is not offered: forgejo-runner copies action code into each job through `/`, which
 * Docker refuses on a read-only root filesystem.
 */
export const FORGE_HOST_RUNNER_HARDENING_BOUNDS = {
  jobUid: { min: 1, max: 65_534 },
  workspaceTmpfsMb: { min: 512, max: 65_536 },
} as const;
export const ForgeHostRunnerHardeningSchema = z.object({
  jobUid: capField(FORGE_HOST_RUNNER_HARDENING_BOUNDS.jobUid),
  workspaceTmpfsMb: capField(FORGE_HOST_RUNNER_HARDENING_BOUNDS.workspaceTmpfsMb),
});
export type ForgeHostRunnerHardening = z.infer<typeof ForgeHostRunnerHardeningSchema>;

export const ForgeHostSettingsSchema = z.object({
  startMode: ForgeHostStartModeSchema,
  /** Reachability from other machines (Theme K). Absent reads as off: 127.0.0.1 only. */
  exposure: ForgeHostExposureSchema.optional(),
  lfs: ForgeHostLfsLimitsSchema.optional(),
  /** The restore drill's cadence (Theme G). Absent reads as monthly. */
  drill: ForgeHostDrillCadenceSchema.optional(),
  /** The storage root and per-category volumes (Theme J). Absent: today's `~/Midnite/Git` layout. */
  storage: StorageSettingsSchema.optional(),
  /** Sandbox the Actions runner (Theme E, experimental, opt-in). Absent reads as off: the Theme D runner. */
  runnerSandbox: z.boolean().optional(),
  /** Per-repo hosts added to the sandbox's egress allowlist (Theme E). Absent: the default list alone. Unused while the sandbox is off. */
  runnerEgress: z
    .array(ForgeHostRepoEgressSchema)
    .max(FORGE_HOST_EGRESS_MAX_REPOS)
    .refine((list) => list.reduce((n, r) => n + r.hosts.length, 0) <= FORGE_HOST_EGRESS_MAX_HOSTS, `at most ${FORGE_HOST_EGRESS_MAX_HOSTS} hosts in all`)
    .optional(),
  /** The sandbox's per-job caps (Theme E). Absent, or any field absent: the default. Unused while the sandbox is off. */
  runnerCaps: ForgeHostRunnerCapsSchema.optional(),
  /** The sandbox's opt-in job hardening (Theme E). Absent, or any field absent: off. Unused while the sandbox is off. */
  runnerHardening: ForgeHostRunnerHardeningSchema.optional(),
  /** Theme L: the host-mode macOS runner's trusted repositories and wall clock. Absent: no host jobs. */
  hostRunner: ForgeHostHostRunnerSettingsSchema.optional(),
});
export type ForgeHostSettings = z.infer<typeof ForgeHostSettingsSchema>;

/** The runtime row: what detection found (Phase 119 Theme B). */
export const ForgeHostRuntimeStatusSchema = z.discriminatedUnion('state', [
  NotSetUpSchema,
  z.object({
    state: z.literal('detected'),
    kind: z.enum(['apple-container', 'colima', 'docker']),
    version: z.string().nullable(),
  }),
  /** No runtime can run a container now; `reason` says what each probe found. */
  z.object({ state: z.literal('missing'), reason: z.string() }),
]);
export type ForgeHostRuntimeStatus = z.infer<typeof ForgeHostRuntimeStatusSchema>;

/** The forge row, mapped from the supervisor's `ForgejoStatus` (Phase 119 Theme B). */
export const ForgeHostForgeStatusSchema = z.discriminatedUnion('state', [
  NotSetUpSchema,
  z.object({
    state: z.literal('running'),
    url: z.string(),
    port: z.number().int().positive(),
    /** The Forgejo release the pinned image carries (`17.0.2`). */
    version: z.string(),
    /** This app started the container (and stops it on quit), or adopted one another midnite app started. */
    owned: z.boolean(),
  }),
  /** On its way up: detecting, pulling, starting, backing up before an upgrade, or creating the admin. */
  z.object({ state: z.literal('starting'), step: z.string() }),
  z.object({ state: z.literal('stopped'), startMode: ForgeHostStartModeSchema }),
  z.object({
    state: z.literal('error'),
    message: z.string(),
    /** A restart is scheduled at this time (ISO); null when the restart budget is spent or the cause needs the user. */
    retryAt: z.string().nullable(),
  }),
]);
export type ForgeHostForgeStatus = z.infer<typeof ForgeHostForgeStatusSchema>;

/** One mirror's import into the local forge. */
export const ForgeHostImportResultSchema = z.object({
  key: z.string(),
  ok: z.boolean(),
  /** The forge repo's clone URL when ok, else why not. */
  detail: z.string(),
});
export type ForgeHostImportResult = z.infer<typeof ForgeHostImportResultSchema>;

/** One runner as the forge lists it. `id` is the forge's own, which `removeRunner` takes. */
export const ForgeHostRunnerSchema = z.object({
  id: z.number().int().nonnegative(),
  name: z.string().max(200),
  online: z.boolean(),
  /** Running a job now (Theme C's blast-radius counts). Absent: the forge did not say. */
  busy: z.boolean().optional(),
});
export type ForgeHostRunner = z.infer<typeof ForgeHostRunnerSchema>;

/** Jobs waiting for a runner on the forge; `null` or absent when the forge cannot list them. */
const QueuedJobsSchema = z.number().int().nonnegative().nullable().optional();

/**
 * The runners row (Theme D). `not-set-up`: this build has no runner supervisor wired. `stopped`: the forge is
 * not running, so no runner is either. `unregistered`: the forge is up with no runner on it. `online` and
 * `offline`: runners are registered (`count`), and at least one / none answers. `error`: the row could not be read.
 */
export const ForgeHostRunnersStatusSchema = z.discriminatedUnion('state', [
  NotSetUpSchema,
  z.object({ state: z.literal('stopped') }),
  z.object({ state: z.literal('unregistered') }),
  z.object({ state: z.literal('online'), count: z.number().int().positive(), runners: z.array(ForgeHostRunnerSchema), queued: QueuedJobsSchema }),
  z.object({ state: z.literal('offline'), count: z.number().int().positive(), runners: z.array(ForgeHostRunnerSchema), queued: QueuedJobsSchema }),
  z.object({ state: z.literal('error'), message: z.string() }),
]);
export type ForgeHostRunnersStatus = z.infer<typeof ForgeHostRunnersStatusSchema>;

export const ForgeHostMirrorsStatusSchema = z.object({
  /** Repos selected in `mirrors.json`. */
  selected: z.number().int().nonnegative(),
  ok: z.number().int().nonnegative(),
  degraded: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  /** Selected repos with no run recorded yet. */
  pending: z.number().int().nonnegative(),
  /** The newest recorded run, ISO. */
  lastRunAt: z.string().nullable(),
  interval: ForgeHostMirrorIntervalSchema,
  /** `mirrors.json` could not be read: the reason, and the counts are zero. */
  error: z.string().optional(),
  /**
   * Which app runs the shared mirror scheduler (`studio`, `git`): the holder of the mirror lease. `null`: no
   * app holds it right now. Absent: the host keeps no lease.
   */
  scheduledBy: z.string().nullable().optional(),
});
export type ForgeHostMirrorsStatus = z.infer<typeof ForgeHostMirrorsStatusSchema>;

export const ForgeHostStorageRootSchema = z.object({
  label: z.string(),
  path: z.string(),
  /** `null`: the folder does not exist yet. */
  bytes: z.number().int().nonnegative().nullable(),
  /** The walk hit its cap: `bytes` is a floor. */
  truncated: z.boolean(),
});

/** What a volume check found for a folder (Theme J.2): `df` for the mount and space, `diskutil info` for the rest. */
export const StorageVolumeInfoSchema = z.object({
  path: z.string(),
  /** The folder actually checked: `path`, or its nearest existing parent when `path` does not exist yet. */
  checkedPath: z.string(),
  mountPoint: z.string().nullable(),
  /** The volume the folder belongs on is mounted. */
  online: z.boolean(),
  /** `diskutil`'s personality (`APFS`, `ExFAT`, …) or `df`'s type; null when unknown. */
  fileSystem: z.string().nullable(),
  freeBytes: z.number().int().nonnegative().nullable(),
  totalBytes: z.number().int().nonnegative().nullable(),
  removable: z.boolean().nullable(),
  internal: z.boolean().nullable(),
  network: z.boolean(),
  /** False on exFAT/FAT/NTFS: the 0600/0700 guarantees cannot hold there. Null when unknown. */
  posixPermissions: z.boolean().nullable(),
  /** One plain sentence each. */
  warnings: z.array(z.string()),
  /** Set when this folder must not be used for the category asked about (a network share for the forge). */
  refused: z.string().optional(),
});
export type StorageVolumeInfo = z.infer<typeof StorageVolumeInfoSchema>;

/** One storage category on the dashboard (Theme J.3/J.5). */
export const StorageCategoryStatusSchema = z.object({
  category: StorageCategorySchema,
  path: z.string(),
  /** On a folder of its own rather than under the root. */
  ownVolume: z.boolean(),
  /** False: its volume is not mounted (`volume offline`). */
  online: z.boolean(),
  freeBytes: z.number().int().nonnegative().nullable(),
  /** `null`: the folder does not exist yet (or is offline). */
  bytes: z.number().int().nonnegative().nullable(),
  truncated: z.boolean(),
  /** Growth over the last seven days of samples; null with no older sample. */
  growthBytes: z.number().int().nullable(),
  /** Free space is below `storage.minFreeBytes`. */
  low: z.boolean(),
});
export type StorageCategoryStatus = z.infer<typeof StorageCategoryStatusSchema>;

/** The blast radius of a move between drives (Theme J.4), shown before anything stops. */
export const StorageMovePlanSchema = z.object({
  from: z.string(),
  to: z.string(),
  files: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  /** Categories that move with the root; one on a folder of its own (or a `mirrors.json` root) stays put. */
  moves: z.array(StorageCategorySchema),
  stays: z.array(z.object({ category: StorageCategorySchema, path: z.string() })),
  target: StorageVolumeInfoSchema,
  /** Why the move cannot run; absent: it can. */
  refused: z.string().optional(),
});
export type StorageMovePlan = z.infer<typeof StorageMovePlanSchema>;

export const StorageMoveResultSchema = z.object({
  from: z.string(),
  to: z.string(),
  files: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  /** Bare mirrors `git fsck` checked at the new place. */
  fsckChecked: z.number().int().nonnegative(),
  /** The manifest written beside the copy (path, size, sha256 of every file). */
  manifest: z.string(),
  /** The old copy, kept until the user deletes it. */
  oldCopy: z.string(),
});
export type StorageMoveResult = z.infer<typeof StorageMoveResultSchema>;


/** LFS usage per mirrored repo, from the manifests' recorded OIDs (Phase 119 Theme I). Shown only when a repo uses LFS or a cap is set. */
export const ForgeHostLfsStatusSchema = z.object({
  repos: z.array(
    z.object({
      key: z.string(),
      objects: z.number().int().nonnegative(),
      bytes: z.number().int().nonnegative(),
      /** `true` when `bytes` is over the per-repo cap. */
      overCap: z.boolean(),
    }),
  ),
  totalBytes: z.number().int().nonnegative(),
  /** The caps in force (`null`: no cap, the default). */
  maxFileBytes: z.number().int().positive().nullable(),
  maxRepoBytes: z.number().int().positive().nullable(),
});
export type ForgeHostLfsStatus = z.infer<typeof ForgeHostLfsStatusSchema>;
/** One mirror's drill outcome: cloned from the bare mirror, `git fsck`, and the manifest checked. */
export const ForgeHostDrillResultSchema = z.object({
  key: z.string(),
  ok: z.boolean(),
  at: z.string(),
  /** What failed, one line each; empty when `ok`. */
  problems: z.array(z.string()),
  /** The drill had nothing to verify the metadata against (a refs-only mirror): it checked the git objects only. */
  refsOnly: z.boolean().optional(),
});
export type ForgeHostDrillResult = z.infer<typeof ForgeHostDrillResultSchema>;

/** The dashboard's drill row (Theme G): cadence, when it last ran, and each mirror's outcome. */
export const ForgeHostDrillStatusSchema = z.object({
  cadence: ForgeHostDrillCadenceSchema,
  lastRunAt: z.string().nullable(),
  /** A drill is running now. */
  running: z.boolean(),
  /** When the next scheduled drill is due (ISO); null when off or never run. */
  nextDueAt: z.string().nullable(),
  results: z.array(ForgeHostDrillResultSchema),
});
export type ForgeHostDrillStatus = z.infer<typeof ForgeHostDrillStatusSchema>;

/**
 * The dashboard's reachability rows (Theme K): what other machines open, the CA to trust (LAN), and the lines that say
 * how. Present only while the forge runs with exposure on; absent is the loopback-only forge.
 */
export const ForgeHostExposureStatusSchema = z.object({
  mode: z.enum(['tailscale', 'lan']),
  url: z.string(),
  /** `ssh://git@host:port/` when Git over SSH is up, else null. */
  sshUrl: z.string().nullable(),
  /** LAN: the local CA's SHA-256, for comparing on the other machine. */
  caFingerprint: z.string().optional(),
  trustSteps: z.array(z.string()).optional(),
  /** Hardening advice shown beside the URL (lockout, two-factor). */
  advice: z.array(z.string()),
});
export type ForgeHostExposureStatus = z.infer<typeof ForgeHostExposureStatusSchema>;

/**
 * The runner sandbox's dashboard section (Theme E), present only while the sandbox is switched on and the runtime is
 * known. `guarantees` is what the sandbox gives on this runtime: `off` is an opt-in setting not turned on, and
 * `not-enforceable` is said outright, never left for the user to assume. `state` says whether that is what is running:
 * `applied` is a sandbox built from the saved settings, `pending` a runner still up from earlier ones, and
 * `not-running` no runner at all.
 */
export const ForgeHostRunnerSandboxStatusSchema = z.object({
  state: z.enum(['applied', 'pending', 'not-running']),
  guarantees: z.array(z.object({ id: z.string(), status: z.enum(['enforced', 'advisory', 'off', 'not-enforceable']), note: z.string() })),
});
export type ForgeHostRunnerSandboxStatus = z.infer<typeof ForgeHostRunnerSandboxStatusSchema>;

/**
 * The host runner's dashboard section (Theme L). `guarantees` restates Theme E's container guarantees for a host job,
 * most of which do not hold; `findings` are this Mac's isolation premises; `refusals` are macOS jobs the trust gate
 * turned away; `recent` are the supervisor's last finished jobs.
 */
export const ForgeHostHostRunnerStatusSchema = z.object({
  /** The supervisor is installed (its root-owned script exists). */
  installed: z.boolean(),
  trustedRepos: z.array(z.string()),
  guarantees: z.array(z.object({ id: z.string(), status: z.enum(['enforced', 'partial', 'does-not-hold']), note: z.string() })),
  findings: z.array(z.object({ id: z.string(), ok: z.boolean(), message: z.string() })),
  refusals: z.array(
    z.object({ repo: z.string(), runId: z.number().int().nonnegative(), job: z.string(), reason: z.string(), message: z.string(), at: z.string() }),
  ),
  recent: z.array(
    z.object({ ticket: z.string(), result: z.string(), exitCode: z.number().int().nullable(), seconds: z.number().nonnegative(), finishedAt: z.string() }),
  ),
  /** Theme L.5: tools dispatched jobs asked for that the host toolchain lacks, newest first, with the admin fix. */
  toolchain: z
    .array(
      z.object({
        repo: z.string(),
        runId: z.number().int().nonnegative(),
        job: z.string(),
        action: z.string(),
        tool: z.string(),
        version: z.string().nullable(),
        message: z.string(),
        fix: z.string().nullable(),
        at: z.string(),
      }),
    )
    .optional(),
  /** Theme L.6: where jobs go — this Mac, or the remote Mac's `user@host` — and why a remote one cannot be reached yet. */
  target: z.object({ kind: z.enum(['local', 'remote']), remoteMac: z.string().optional(), note: z.string().optional() }).optional(),
});
export type ForgeHostHostRunnerStatus = z.infer<typeof ForgeHostHostRunnerStatusSchema>;

export const ForgeHostStatusSchema = z.object({
  runtime: ForgeHostRuntimeStatusSchema,
  forge: ForgeHostForgeStatusSchema,
  runners: ForgeHostRunnersStatusSchema,
  /** The runner sandbox (Theme E). Absent while it is off, or before a runtime is known. */
  runnerSandbox: ForgeHostRunnerSandboxStatusSchema.optional(),
  mirrors: ForgeHostMirrorsStatusSchema,
  storage: z.object({
    roots: z.array(ForgeHostStorageRootSchema),
    /** Per category (Theme J): where it lives, whether its volume is mounted, space and growth. */
    categories: z.array(StorageCategoryStatusSchema).optional(),
    /** Why mirrors (and LFS uploads) are paused right now — a volume offline or space low; absent: not paused. */
    paused: z.string().optional(),
  }),
  lfs: ForgeHostLfsStatusSchema.optional(),
  /** Reachability from other machines (Theme K). Absent: loopback only. */
  exposure: ForgeHostExposureStatusSchema.optional(),
  /** The restore drill (Theme G). Absent from a host that runs none. */
  drill: ForgeHostDrillStatusSchema.optional(),
  /** The host-mode macOS runner (Theme L). Absent from a host that composes none. */
  hostRunner: ForgeHostHostRunnerStatusSchema.optional(),
});
export type ForgeHostStatus = z.infer<typeof ForgeHostStatusSchema>;

export const ForgeHostRequestSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('status') }),
  z.object({ op: z.literal('picker') }),
  /** Unregisters one runner from the forge and stops the runner container if it was that runner. The caller confirms first. */
  z.object({ op: z.literal('removeRunner'), id: z.number().int().nonnegative() }),
  /** Add-by-URL: parsed and checked by main, not saved until `saveSelection`. */
  z.object({ op: z.literal('parseUrl'), url: z.string().min(1).max(2048) }),
  /** Replaces `mirrors.json`'s repo list (and optionally its interval); run state is kept for repos still chosen. */
  z.object({
    op: z.literal('saveSelection'),
    repos: z.array(ForgeHostMirrorRepoSchema).max(5000),
    interval: ForgeHostMirrorIntervalSchema.optional(),
  }),
  /** The local forge (Phase 119 Theme B): start or stop it now, whatever the start mode says. */
  z.object({ op: z.literal('forgeStart') }),
  z.object({ op: z.literal('forgeStop') }),
  z.object({ op: z.literal('settings') }),
  z.object({ op: z.literal('saveSettings'), settings: ForgeHostSettingsSchema }),
  /** Push every selected mirror on disk (or the listed keys) into the running forge; idempotent. */
  z.object({ op: z.literal('importMirrors'), keys: z.array(z.string().min(1).max(700)).max(5000).optional() }),
  /** What deleting a mirror would lose, for the confirm: its refs and its bytes on disk. */
  z.object({ op: z.literal('mirrorBlastRadius'), key: z.string().min(1).max(700) }),
  /** De-select a mirrored repo and move its bare repo and metadata to the Trash. */
  z.object({ op: z.literal('deleteMirror'), key: z.string().min(1).max(700) }),
  /** Run the restore drill now for every selected mirror (Theme G). */
  z.object({ op: z.literal('drillRun') }),
  /** Theme J.2: what a folder's volume is (filesystem, space, removable, network) before it is chosen. Reads only. */
  z.object({ op: z.literal('storageInspect'), path: z.string().min(1).max(1024), category: StorageCategorySchema.optional() }),
  /** Theme J.4: what moving the storage root to `root` would copy, and whether it can. Reads only. */
  z.object({ op: z.literal('storageMovePlan'), root: z.string().min(1).max(1024) }),
  /** Stop, copy with checksums, verify, switch the root; the old copy stays. The caller confirms the plan first. */
  z.object({ op: z.literal('storageMove'), root: z.string().min(1).max(1024) }),
  /** Clears a move marker whose process is gone (a crash mid-move); refuses while that move still runs. */
  z.object({ op: z.literal('storageMoveClear') }),
  /**
   * Restore a mirror to a new, empty remote (Theme G): a URL the user created, or the local forge. The caller
   * confirms the blast radius first (`mirrorBlastRadius`).
   */
  z.object({
    op: z.literal('restoreMirror'),
    key: z.string().min(1).max(700),
    target: z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('url'),
        url: z.string().min(1).max(2048),
        /** Create the (private) repository through the forge adapter first, so the user need not make it by hand. */
        create: z.boolean().optional(),
      }),
      z.object({ kind: z.literal('forgejo') }),
    ]),
  }),
  /**
   * Accounts for other people (Theme K.5): the admin creates a user; registration stays off. The password is returned
   * once and the user must change it at first sign-in.
   */
  z.object({ op: z.literal('createForgeUser'), username: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,38}$/), email: z.string().email().max(254) }),
  /** A one-repo runner registration token and the commands to register a runner on another machine (Theme K.6). */
  z.object({ op: z.literal('remoteRunnerSetup'), owner: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/), repo: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/) }),
  /**
   * Theme L: writes the host runner's generated supervisor and LaunchDaemon to the staging folder and returns the
   * steps an administrator runs. Runs nothing privileged itself.
   */
  z.object({ op: z.literal('hostRunnerSetup') }),
  /** A repo's recent runs on the local forge (Theme E's runs view). */
  z.object({ op: z.literal('runs'), owner: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/), repo: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/) }),
  /** Download a run's artefacts, quarantined, into `~/Midnite/Git/artifacts/<run>/` (Theme E). */
  z.object({
    op: z.literal('downloadArtifacts'),
    owner: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/),
    repo: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/),
    runId: z.number().int().nonnegative(),
  }),
  /** Re-create a mirror's issues and comments on a new remote through its forge adapter (Theme G); the losses come back in the report. */
  z.object({ op: z.literal('replayMetadata'), key: z.string().min(1).max(700), targetUrl: z.string().min(1).max(2048) }),
]);
export type ForgeHostRequest = z.infer<typeof ForgeHostRequestSchema>;

/** `createForgeUser`'s answer; the password is shown once. */
export type ForgeHostCreatedUser = { username: string; password: string; signInUrl: string };
/** `remoteRunnerSetup`'s answer: lines to run on the other machine. The token is single-repo and shown once. */
export type ForgeHostRemoteRunnerSetup = { instance: string; steps: string[] };

/** `hostRunnerSetup`'s answer: the staged files and the steps to install them, in order. `admin`: the step needs sudo. */
export type ForgeHostHostRunnerSetup = { staged: string[]; steps: { title: string; admin: boolean; commands: string[] }[] };

/** One run on the local forge, as the runs view lists it. */
export type ForgeHostRun = { id: number; name: string; status: string; sha: string; branch: string | null; url: string | null };
/** `downloadArtifacts`' answer: the quarantined folder and how many files landed in it. */
export type ForgeHostArtifactsResult = { dir: string; files: number; skippedExpired: number };

/** One shape, not a union (`GitOpResult<T>` distributes over a union): a row, or why there is none. */
export type ForgeHostParsedUrl = { row: ForgeHostPickerRow | null; reason: string | null };

/** `mirrorBlastRadius`'s answer: `exists: false` when there is nothing on disk for that key. */
export type ForgeHostMirrorBlastRadius = { key: string; exists: boolean; refs: number; bytes: number };
/** `deleteMirror`'s answer: what went to the Trash. */
export type ForgeHostMirrorDeleted = { key: string; trashed: number; selected: number };

/** `restoreMirror`'s answer: where it went and how (`mirror` is `push --mirror`; `heads-tags` leaves `refs/pull/*` behind, which GitHub and Forgejo refuse). */
export type ForgeHostRestoreResult = { key: string; target: string; mode: 'mirror' | 'heads-tags'; refs: number };

/** `replayMetadata`'s answer: what was re-created, what failed, and what a re-creation can never carry. */
export type ForgeHostReplayReport = {
  key: string;
  issues: { created: number; closed: number; failed: number };
  comments: { created: number; failed: number };
  /** `old number -> new number`, so a reader can map references. */
  numberMap: Record<string, number>;
  /** Failures, one line each (capped). */
  problems: string[];
  /** What the re-creation cannot restore, stated every time. */
  losses: string[];
};

/**
 * What a metadata re-creation can never carry (Theme G). One list, read by main (it returns it with every
 * report), the confirm and the runbook, so the three cannot drift apart.
 */
export const FORGE_HOST_REPLAY_LOSSES: readonly string[] = [
  'Authors: everything is created by the account used for the restore; the original author is named in the text only.',
  'Timestamps: created and updated times are the restore time; the original date is in the text.',
  'Issue bodies: carried over below the header, except for issues a mirror exported before it read bodies; refresh the mirror first.',
  'Labels, milestones, assignees: named in the header, not applied.',
  'Pull requests, reviews and inline review threads: not re-created. They stay readable in the mirror’s metadata files.',
  'Reactions, releases and their assets, projects, wikis, webhooks, secrets and CI history: not re-created.',
  'Numbers: issues are numbered by the new remote, so #12 may become #3; the number map says which is which.',
];
