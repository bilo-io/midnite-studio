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

export const ForgeHostSettingsSchema = z.object({
  startMode: ForgeHostStartModeSchema,
  lfs: ForgeHostLfsLimitsSchema.optional(),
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
    /** The Forgejo release the pinned image carries (`15.0.12`). */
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
});
export type ForgeHostRunner = z.infer<typeof ForgeHostRunnerSchema>;

/**
 * The runners row (Theme D). `not-set-up`: this build has no runner supervisor wired. `stopped`: the forge is
 * not running, so no runner is either. `unregistered`: the forge is up with no runner on it. `online` and
 * `offline`: runners are registered (`count`), and at least one / none answers. `error`: the row could not be read.
 */
export const ForgeHostRunnersStatusSchema = z.discriminatedUnion('state', [
  NotSetUpSchema,
  z.object({ state: z.literal('stopped') }),
  z.object({ state: z.literal('unregistered') }),
  z.object({ state: z.literal('online'), count: z.number().int().positive(), runners: z.array(ForgeHostRunnerSchema) }),
  z.object({ state: z.literal('offline'), count: z.number().int().positive(), runners: z.array(ForgeHostRunnerSchema) }),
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

export const ForgeHostStatusSchema = z.object({
  runtime: ForgeHostRuntimeStatusSchema,
  forge: ForgeHostForgeStatusSchema,
  runners: ForgeHostRunnersStatusSchema,
  mirrors: ForgeHostMirrorsStatusSchema,
  storage: z.object({ roots: z.array(ForgeHostStorageRootSchema) }),
  lfs: ForgeHostLfsStatusSchema.optional(),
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
]);
export type ForgeHostRequest = z.infer<typeof ForgeHostRequestSchema>;

/** One shape, not a union (`GitOpResult<T>` distributes over a union): a row, or why there is none. */
export type ForgeHostParsedUrl = { row: ForgeHostPickerRow | null; reason: string | null };

/** `mirrorBlastRadius`'s answer: `exists: false` when there is nothing on disk for that key. */
export type ForgeHostMirrorBlastRadius = { key: string; exists: boolean; refs: number; bytes: number };
/** `deleteMirror`'s answer: what went to the Trash. */
export type ForgeHostMirrorDeleted = { key: string; trashed: number; selected: number };
