import type { z } from 'zod';

import type { AccountBridge, BillingBridge, EntitlementsBridge } from '../account';
import type { AdsBridge, RemoteConfigBridge } from '../remote-config';
import type { TenantsBridge } from '../tenants';
import type { ActLogEvent, ActRunResult, ActStatus, ActWorkflow } from '../act';

import type {
  ApiRunDoneEvent,
  ApiRunEvent,
  ConnectionConfig,
  ForgeChangedEvent,
  GitOpResult,
  GraphRow,
  MetricSample,
  Ref,
  ReflogEntry,
  Remote,
  RepoDescriptor,
  RepoStats,
  StashDropResult,
  StashEntry,
  StatusCounts,
  StatusResult,
  SyncStatusEvent,
  WatchEvent,
  WindowDescriptor,
  WindowRole,
  WorkspaceDescriptor,
  Worktree,
} from '../domain';
import type { AgentLimitTrip } from '../agent-limits';
import type { ToolApprovalHookInfo, ToolApprovalRequest, ToolApprovalResolved } from '../tool-policy';
import type { CompanionDigest, CompanionSnapshot } from '../companion';
import type { CommandId } from '../keybindings';
import type { SuiteLinkLanding } from '../suite-link';
import type { StartupAgentConsent, StartupAiAgent, StartupAiSettings, StartupAiTest, StartupEmailResult, StartupInvestorDraft, StartupChangedEvent, StartupLedgerSummary, StartupPdfExport, StartupRequest, StartupResult, StartupSnapshot } from '../startup';
import type { SuitePrefsSetRequest, SuitePrefsSetResponse, SuitePrefsSnapshot } from '../suite-prefs';
import type { SongChat } from '../media-music-chat';
import type { ModelLibraryMigrateResult, ModelLibraryNode } from '../media-model-library';
import type { ModelMeshResult } from '../media-model-mesh';
import type { ModelOpEntry } from '../model-geometry/mesh/ops-log';
import type { Sf3dGenerateRequest, Sf3dGenerateResult, Sf3dProgressEvent, Sf3dStatus } from '../media-model-sf3d';
import type {
  AnimationChangedEvent,
  AnimationClip,
  AnimationClipResult,
  AnimationImportResult,
  AnimationListResult,
  AnimationPatch,
  AnimationProgressEvent,
  AnimationReadResult,
  SketchfabLicence,
  SketchfabSearchResult,
  SketchfabStatusResult,
} from '../media-animation';
import type { SimKind, SimScenario, SimScenarioDraft, SimScenarioId, SimScenarioSummary } from '../simulator';
import type {
  ImportMapping, ImportCommitRow, ImportCommitResult, ImportPick, ImportPreview, JournalEntry, LedgerAccountInput, LedgerBook, LedgerPostInput, LedgerReportKind,
  LedgerResult, LedgerTaxEstimate, TaxJurisdictionId, LedgerEntity, LedgerAccount, LedgerChangedPayload,
} from '../ledger';
import type { LedgerReport } from '../ledger-reports';
import type {
  HealthDate,
  HealthDay,
  HealthFood,
  HealthFoodId,
  HealthMonthLog,
  HealthPlan,
  HealthPlanId,
  HealthProfile,
} from '../health';
import type {
  ForgeHostDrillResult,
  ForgeHostCreatedUser,
  ForgeHostRemoteRunnerSetup,
  ForgeHostHostRunnerSetup,
  ForgeHostRun,
  ForgeHostArtifactsResult,
  StorageCategory,
  StorageVolumeInfo,
  StorageMovePlan,
  StorageMoveResult,
  ForgeHostReplayReport,
  ForgeHostRestoreResult,
  ForgeHostImportResult,
  ForgeHostMirrorBlastRadius,
  ForgeHostMirrorDeleted,
  ForgeHostParsedUrl,
  ForgeHostMirrorInterval,
  ForgeHostMirrorRepo,
  ForgeHostPicker,
  ForgeHostSettings,
  ForgeHostStatus,
} from '../forge-host';
import type { ScienceDiscipline, ScienceExportFormat, ScienceImportFormat, ScienceNotebook, ScienceNotebookId, ScienceNotebookSummary, ScienceCell } from '../science';
import type { SfxGenerateRequest, SfxGenerateResult, SfxProgressEvent, SfxStatus } from '../media-sfx';
import type { PerfMark } from '../perf';
import type { LoopDriverIterationEvent } from '../loop-driver';
import type * as S from './schemas';
import type { GitIdentitySetRequest, GitIdentityGetResponse, GitIdentitySetResponse } from '../git-identity';
import type {
  SetupProbeRequest,
  SetupProbeResponse,
  SetupRevealRequest,
  SetupRevealResponse,
} from '../setup';
import type { SecurityScanContentRequest, SecurityScanContentResponse } from '../security-scan';
import type { SystemMemoryResponse } from '../system-memory';

type In<T extends z.ZodTypeAny> = z.input<T>;

/** `mediaModelLibrary`'s `op` union, one typed method per op (all over the same channel). */
export type ModelLibraryBridge = {
  list: (req: { repoId: string }) => Promise<GitOpResult<{ tree: ModelLibraryNode[] }>>;
  /** Move flat outputs into per-model folders; never deletes. Idempotent. */
  migrate: (req: { repoId: string }) => Promise<GitOpResult<ModelLibraryMigrateResult>>;
  rename: (req: { repoId: string; path: string; to: string }) => Promise<GitOpResult<{ path: string }>>;
  move: (req: { repoId: string; path: string; toGroup: string }) => Promise<GitOpResult<{ path: string }>>;
  delete: (req: { repoId: string; path: string }) => Promise<GitOpResult>;
  duplicate: (req: { repoId: string; path: string }) => Promise<GitOpResult<{ path: string }>>;
  newGroup: (req: { repoId: string; parent: string; name: string }) => Promise<GitOpResult<{ path: string }>>;
};

/** `mediaModelMesh`'s `op` union (Phase 104 Theme A): sculpt mesh files and their op log. */
export type ModelMeshBridge = {
  read: (req: ModelMeshScope) => Promise<GitOpResult<ModelMeshResult>>;
  write: (req: ModelMeshScope & { data: Uint8Array; ops?: ModelOpEntry[] }) => Promise<GitOpResult<ModelMeshResult>>;
  appendOps: (req: ModelMeshScope & { ops: ModelOpEntry[] }) => Promise<GitOpResult<ModelMeshResult>>;
  readOps: (req: ModelMeshScope & { limit?: number }) => Promise<GitOpResult<ModelMeshResult>>;
  /** A texture PNG beside the design (Phase 104 Theme G); `src` is a `.png` path. */
  writeTexture: (req: ModelMeshScope & { data: Uint8Array }) => Promise<GitOpResult<ModelMeshResult>>;
};
type ModelMeshScope = { repoId: string; project: string; dir: string; src: string };

/** `mediaModelSf3d`'s `op` union, one typed method per op (Phase 103 Theme J). */
export type Sf3dBridge = {
  status: () => Promise<GitOpResult<Sf3dStatus>>;
  consent: (req: { licenceSha256: string; revenueAcknowledged: true }) => Promise<GitOpResult<Sf3dStatus>>;
  revokeConsent: () => Promise<GitOpResult<Sf3dStatus>>;
  /** Resolves when the install ends (verified, failed or cancelled); progress arrives on `onProgress`. */
  install: () => Promise<GitOpResult<Sf3dStatus>>;
  cancelInstall: () => Promise<GitOpResult>;
  uninstall: () => Promise<GitOpResult<Sf3dStatus>>;
  generate: (req: Sf3dGenerateRequest) => Promise<GitOpResult<Sf3dGenerateResult>>;
  cancelGenerate: (req: { generationId: string }) => Promise<GitOpResult>;
  onProgress: (handler: (event: Sf3dProgressEvent) => void) => Unsubscribe;
};

/** `mediaSfx`'s `op` union (Media ▸ SFX, Stable Audio Open Small), one typed method per op — SF3D's shape. */
export type SfxBridge = {
  status: () => Promise<GitOpResult<SfxStatus>>;
  consent: (req: { licenceSha256: string; revenueAcknowledged: true }) => Promise<GitOpResult<SfxStatus>>;
  revokeConsent: () => Promise<GitOpResult<SfxStatus>>;
  /** Resolves when the install ends (verified, failed or cancelled); progress arrives on `onProgress`. */
  install: () => Promise<GitOpResult<SfxStatus>>;
  cancelInstall: () => Promise<GitOpResult>;
  uninstall: () => Promise<GitOpResult<SfxStatus>>;
  generate: (req: SfxGenerateRequest) => Promise<GitOpResult<SfxGenerateResult>>;
  cancelGenerate: (req: { generationId: string }) => Promise<GitOpResult>;
  onProgress: (handler: (event: SfxProgressEvent) => void) => Unsubscribe;
};

/** `health`'s `op` union (Health, Phase 128), one typed method per op. */
export type HealthBridge = {
  getProfile: () => Promise<GitOpResult<{ profile: HealthProfile | null }>>;
  putProfile: (req: { profile: HealthProfile }) => Promise<GitOpResult>;
  getMonths: (req: { from: string; to: string }) => Promise<GitOpResult<{ months: HealthMonthLog[]; quarantined: number }>>;
  putDay: (req: { date: HealthDate; day: HealthDay }) => Promise<GitOpResult<{ updatedAt: string }>>;
  getFoods: () => Promise<GitOpResult<{ foods: HealthFood[] }>>;
  upsertFood: (req: { food: HealthFood }) => Promise<GitOpResult>;
  removeFood: (req: { id: HealthFoodId }) => Promise<GitOpResult>;
  listPlans: () => Promise<GitOpResult<{ plans: HealthPlan[]; quarantined: number }>>;
  writePlan: (req: { plan: HealthPlan }) => Promise<GitOpResult>;
  removePlan: (req: { id: HealthPlanId }) => Promise<GitOpResult>;
  exportAll: () => Promise<GitOpResult<{ path: string } | { cancelled: true }>>;
  eraseAll: () => Promise<GitOpResult>;
};

/** `forgeHost`'s `op` union (Midnite Git, Phase 119 Theme C), one typed method per op. */
export type ForgeHostBridge = {
  status: () => Promise<GitOpResult<ForgeHostStatus>>;
  picker: () => Promise<GitOpResult<ForgeHostPicker>>;
  parseUrl: (req: { url: string }) => Promise<GitOpResult<ForgeHostParsedUrl>>;
  saveSelection: (req: { repos: ForgeHostMirrorRepo[]; interval?: ForgeHostMirrorInterval }) => Promise<GitOpResult<{ selected: number }>>;
  forgeStart: () => Promise<GitOpResult>;
  forgeStop: () => Promise<GitOpResult>;
  settings: () => Promise<GitOpResult<ForgeHostSettings>>;
  saveSettings: (req: { settings: ForgeHostSettings }) => Promise<GitOpResult<ForgeHostSettings>>;
  importMirrors: (req?: { keys?: string[] }) => Promise<GitOpResult<{ results: ForgeHostImportResult[] }>>;
  mirrorBlastRadius: (req: { key: string }) => Promise<GitOpResult<ForgeHostMirrorBlastRadius>>;
  deleteMirror: (req: { key: string }) => Promise<GitOpResult<ForgeHostMirrorDeleted>>;
  removeRunner: (req: { id: number }) => Promise<GitOpResult>;
  drillRun: () => Promise<GitOpResult<{ results: ForgeHostDrillResult[] }>>;
  /** Theme J.2: the volume check for a folder about to hold Midnite Git's data. */
  storageInspect: (req: { path: string; category?: StorageCategory }) => Promise<GitOpResult<StorageVolumeInfo>>;
  /** Theme J.4: the move's blast radius; then the move itself, and clearing a crashed one's marker. */
  storageMovePlan: (req: { root: string }) => Promise<GitOpResult<StorageMovePlan>>;
  storageMove: (req: { root: string }) => Promise<GitOpResult<StorageMoveResult>>;
  storageMoveClear: () => Promise<GitOpResult>;
  restoreMirror: (req: { key: string; target: { kind: 'url'; url: string } | { kind: 'forgejo' } }) => Promise<GitOpResult<ForgeHostRestoreResult>>;
  replayMetadata: (req: { key: string; targetUrl: string }) => Promise<GitOpResult<ForgeHostReplayReport>>;
  /** Theme K.5: the admin creates an account for another person (registration stays off). */
  createForgeUser: (req: { username: string; email: string }) => Promise<GitOpResult<ForgeHostCreatedUser>>;
  /** Theme K.6: a one-repo runner token and the steps to register a runner on another machine. */
  remoteRunnerSetup: (req: { owner: string; repo: string }) => Promise<GitOpResult<ForgeHostRemoteRunnerSetup>>;
  /** Theme L: stages the host runner's generated files and returns the admin steps; runs nothing privileged. */
  hostRunnerSetup: () => Promise<GitOpResult<ForgeHostHostRunnerSetup>>;
  runs: (req: { owner: string; repo: string }) => Promise<GitOpResult<ForgeHostRun[]>>;
  downloadArtifacts: (req: { owner: string; repo: string; runId: number }) => Promise<GitOpResult<ForgeHostArtifactsResult>>;
};

/** `science`'s `op` union (Science notebooks, Phase 126), one typed method per op. */
export type ScienceBridge = {
  list: () => Promise<GitOpResult<{ notebooks: ScienceNotebookSummary[]; quarantined: number }>>;
  read: (req: { id: ScienceNotebookId }) => Promise<GitOpResult<{ notebook: ScienceNotebook }>>;
  create: (req: { title: string; discipline: ScienceDiscipline; cells: ScienceCell[] }) => Promise<GitOpResult<{ notebook: ScienceNotebook }>>;
  write: (req: { notebook: ScienceNotebook }) => Promise<GitOpResult<{ updatedAt: string }>>;
  rename: (req: { id: ScienceNotebookId; title: string }) => Promise<GitOpResult>;
  remove: (req: { id: ScienceNotebookId }) => Promise<GitOpResult>;
  importStructure: () => Promise<GitOpResult<{ name: string; format: 'xyz' | 'pdb' | 'mol'; text: string } | { cancelled: true }>>;
  importTable: () => Promise<GitOpResult<{ name: string; format: 'csv' | 'tsv' | 'json'; text: string } | { cancelled: true }>>;
  /** `name` is the saved file's name; the renderer never sees the path. */
  exportNotebook: (req: { format: ScienceExportFormat; content: string; suggestedName: string }) => Promise<GitOpResult<{ name: string } | { cancelled: true }>>;
  importNotebook: () => Promise<GitOpResult<{ name: string; format: ScienceImportFormat; text: string } | { cancelled: true }>>;
};

/** `simulator`'s `op` union (Simulator scenarios, Phase 127), one typed method per op. */
export type SimulatorBridge = {
  list: (req?: { kind?: SimKind }) => Promise<GitOpResult<{ scenarios: SimScenarioSummary[]; quarantined: number }>>;
  read: (req: { id: SimScenarioId }) => Promise<GitOpResult<{ scenario: SimScenario }>>;
  save: (req: { id?: SimScenarioId; scenario: SimScenarioDraft }) => Promise<GitOpResult<{ scenario: SimScenario }>>;
  rename: (req: { id: SimScenarioId; title: string }) => Promise<GitOpResult>;
  remove: (req: { id: SimScenarioId }) => Promise<GitOpResult>;
};

/** `ledger`'s `op` union (Double-entry books, Phase 129), one typed method per op. Every method answers `LedgerResult`. */
export type LedgerBridge = {
  listBooks: () => Promise<LedgerResult<{ books: LedgerBookSummary[] }>>;
  getBook: (req: { bookId: string }) => Promise<LedgerResult<LedgerBookDetail>>;
  createBook: (req: { name: string; entity: LedgerEntity; currency: string; fiscalYearStart: { month: number; day: number }; template: LedgerEntity }) => Promise<LedgerResult<{ book: LedgerBook }>>;
  updateBook: (req: { bookId: string; patch: { name?: string; lockedThrough?: string | null; jurisdiction?: TaxJurisdictionId | null } }) => Promise<LedgerResult<{ book: LedgerBook }>>;
  upsertAccount: (req: { bookId: string; account: LedgerAccountInput }) => Promise<LedgerResult<{ account: LedgerAccount }>>;
  archiveAccount: (req: { bookId: string; accountId: string }) => Promise<LedgerResult<{ account: LedgerAccount }>>;
  post: (req: { bookId: string; entry: LedgerPostInput }) => Promise<LedgerResult<{ entry: JournalEntry }>>;
  reverse: (req: { bookId: string; entryId: string; date: string; reason: string }) => Promise<LedgerResult<{ entry: JournalEntry }>>;
  journal: (req: { bookId: string; from?: string; to?: string; accountId?: string; query?: string; cursor?: string; limit?: number }) => Promise<LedgerResult<{ entries: JournalEntry[]; nextCursor: string | null }>>;
  balances: (req: { bookId: string; asOf: string }) => Promise<LedgerResult<{ balances: { accountId: string; debit: number; credit: number }[] }>>;
  report: (req: { bookId: string; kind: LedgerReportKind; from: string; to: string }) => Promise<LedgerResult<LedgerReport>>;
  exportReport: (req: { bookId: string; kind: LedgerReportKind; from: string; to: string }) => Promise<LedgerResult<{ path: string | null }>>;
  importPick: (req: { bookId: string }) => Promise<LedgerResult<ImportPick | null>>;
  importPreview: (req: { bookId: string; mapping: ImportMapping }) => Promise<LedgerResult<ImportPreview>>;
  importCommit: (req: { bookId: string; mapping: ImportMapping; rows: ImportCommitRow[] }) => Promise<LedgerResult<ImportCommitResult>>;
  /** `taxYear` is the year the tax year starts in: `2026` is 2026-27. */
  taxEstimate: (req: { bookId: string; taxYear: number }) => Promise<LedgerResult<LedgerTaxEstimate>>;
  /** Fires after any write to a book (this window's or another app's, once seen): `{ bookId, revision }`. */
  onChanged: (handler: (event: LedgerChangedPayload) => void) => Unsubscribe;
};

/** A book as the picker lists it: no accounts, plus whether this process can write it. */
export type LedgerBookSummary = Pick<LedgerBook, 'id' | 'name' | 'entity' | 'currency'> & {
  readOnly: boolean;
  revision: number;
  /** Journal lines that failed their schema (1-based; empty when `book.json` itself is unreadable) and the book folder to look in. */
  corrupt?: { lines: number[]; path: string };
};

/** One book in full: its chart of accounts and whether this process can write it (`getBook`). */
export type LedgerBookDetail = {
  book: LedgerBook;
  readOnly: boolean;
  /** The app holding the writer lock when this process is read-only for that reason. */
  lockedBy: string | null;
  revision: number;
  corrupt?: { lines: number[]; path: string };
};

/** `mediaAnimation`'s `op` union (Media ▸ Animations, Phase 125), one typed method per op. */
export type AnimationBridge = {
  list: () => Promise<GitOpResult<AnimationListResult>>;
  /** Opens the native file picker and imports what is picked; `cancelled` when it is dismissed. */
  importFiles: () => Promise<GitOpResult<AnimationImportResult>>;
  /** Opens the native folder picker and imports every clip file under it. */
  importFolder: () => Promise<GitOpResult<AnimationImportResult>>;
  /** A dropped file: its bytes (base64), never its path. */
  importBytes: (req: { name: string; dataBase64: string; folder?: string }) => Promise<GitOpResult<AnimationImportResult>>;
  update: (req: { id: AnimationClip['id']; patch: AnimationPatch }) => Promise<GitOpResult<AnimationClipResult>>;
  remove: (req: { id: AnimationClip['id'] }) => Promise<GitOpResult>;
  read: (req: { id: AnimationClip['id'] }) => Promise<GitOpResult<AnimationReadResult>>;
  /** Sketchfab (Theme E): whether the user's token is set — never its value. */
  sketchfabStatus: () => Promise<GitOpResult<SketchfabStatusResult>>;
  sketchfabSearch: (req: { q: string; licences: SketchfabLicence[]; cursor?: string }) => Promise<GitOpResult<SketchfabSearchResult>>;
  /** Downloads one model's GLB into the library; the clip it became comes back. */
  sketchfabDownload: (req: { uid: string }) => Promise<GitOpResult<AnimationImportResult>>;
  sketchfabCancel: (req: { uid: string }) => Promise<GitOpResult>;
  onChanged: (handler: (event: AnimationChangedEvent) => void) => Unsubscribe;
  onProgress: (handler: (event: AnimationProgressEvent) => void) => Unsubscribe;
};

/**
 * Unsubscribe handle. Every subscription returns one — the renderer's effects
 * call it on cleanup, and without it a StrictMode double-mount silently
 * accumulates duplicate `ipcRenderer.on` listeners (each pty byte then arrives
 * twice, each watch event triggers two refetches).
 */
export type Unsubscribe = () => void;

/**
 * The window-chrome contract from `@bilo-io/shell`, restated structurally.
 *
 * `shared` depends on zod and nothing else (it is imported by the Electron main
 * process, which must not pull a React package into its module graph), so it
 * cannot import the type from shell. The renderer asserts the two stay
 * compatible with a compile-time check — see packages/app/src/services/ipc.
 */
export type DesktopPlatform = 'darwin' | 'win32' | 'linux';

export type WindowChromeBridge = {
  platform: DesktopPlatform;
  frameless: boolean;
  onFullscreenChange: (handler: (fullscreen: boolean) => void) => Unsubscribe;
  onFocusChange: (handler: (focused: boolean) => void) => Unsubscribe;
  setBackgroundColor: (color: string) => void;
  /**
   * Double-click on the title bar's drag region (a frameless window has no native bar for macOS to zoom
   * from). Main maximises or restores, and ignores it in full screen. Optional: Studio's own preload and
   * a browser host may omit it.
   */
  toggleMaximize?: () => void;
};

/**
 * Everything the preload exposes on `window.midniteStudio`. This type is the
 * renderer's only view of the main process — it may not import `electron`, so
 * this is the API surface in full.
 */
export type MidniteStudioBridge = {
  /**
   * Midnyte Account (Phase 156 Theme C): sign in through the system browser, sign
   * out, read who is signed in. Optional — nothing waits on it (`AUTH_REQUIRED`).
   * Channels are `ACCOUNT_CHANNELS`; the launcher exposes the same shape.
   */
  account: AccountBridge;
  /**
   * Midnyte Account tenants (Phase 156 Theme F): the caller's tenants, members,
   * invites, role changes and default tenant, over `TENANT_CHANNELS`. Each call
   * answers a `TenantOpResult` (`unauthorized` when signed out); the server
   * decides who may do what (`rbac.ts`).
   */
  tenants: TenantsBridge;
  /**
   * What the signed-in plan unlocks (Phase 156 Theme E), cached by main with an
   * offline grace until `validUntil`. Signed out is `ANONYMOUS_ENTITLEMENTS`.
   */
  entitlements: EntitlementsBridge;
  /** Opens Stripe Checkout / the Customer Portal in the system browser (Phase 156 Theme E). */
  billing: BillingBridge;
  /** Remote config: flags, banners, ad cadence (Phase 157 Theme A). */
  remoteConfig: RemoteConfigBridge;
  ads: AdsBridge;
  /**
   * The user's home directory, as an absolute path.
   *
   * A constant for the life of the process, so it is a value rather than a
   * channel — the terminal header `~`-collapses its path on first paint, and an
   * async round-trip for a fact that never changes would show the un-collapsed
   * path first and then rewrite it.
   *
   * The renderer may not import `node:path` or `node:os` (see the package
   * boundaries in CLAUDE.md), which is the whole reason this crosses here.
   */
  homeDir: string;

  /**
   * This build's semantic version, as `app.getVersion()` reports it.
   *
   * A plain value for the same reason `homeDir` is one — see `APP_VERSION_ARG`,
   * which is how it crosses.
   */
  appVersion: string;

  /**
   * This machine's hostname, as an absolute-truth string.
   *
   * Here for the same reason as `homeDir`, and needed for a reason that is not
   * obvious: `window.location.hostname` is the *page's* host, which in this app
   * is `localhost` under the dev server and empty under `file://` in the
   * packaged build. Neither is the machine. OSC 7 payloads routinely carry the
   * real hostname — `printf '\e]7;file://%s%s\a' "$HOST" "$PWD"` is the
   * canonical emitter — so a cwd parser that compared against the page's host
   * would reject every one of them.
   */
  hostname: string;

  repos: {
    open: (req: In<typeof S.RepoOpenRequest>) => Promise<z.infer<typeof S.RepoOpenResponse>>;
    list: () => Promise<RepoDescriptor[]>;
    logo: (req: In<typeof S.RepoLogoRequest>) => Promise<z.infer<typeof S.RepoLogoResponse>>;
    close: (req: In<typeof S.RepoCloseRequest>) => Promise<void>;
    refs: (req: In<typeof S.RepoRefsRequest>) => Promise<Ref[]>;
    worktrees: (req: In<typeof S.RepoWorktreesRequest>) => Promise<Worktree[]>;
    worktreeAdd: (req: In<typeof S.WorktreeAddRequest>) => Promise<GitOpResult>;
    worktreeRemove: (req: In<typeof S.WorktreeRemoveRequest>) => Promise<GitOpResult>;
    /** Persist the sidebar's user-defined order. Fire-and-forget: a dropped
     *  message costs an order, not correctness. */
    reorder: (req: In<typeof S.RepoReorderRequest>) => void;
    /** Native directory picker. Resolves to null when the user cancels. */
    pickDirectory: () => Promise<string | null>;
    /** `git clone` into a user-chosen destination, then register it like
     *  `open` — the reachable-repos picker's clone half (Theme C). */
    clone: (req: In<typeof S.RepoCloneRequest>) => Promise<z.infer<typeof S.RepoCloneResponse>>;
    /**
     * Resolve an abbreviated hex revision to its full commit sha.
     *
     * Resolves `{sha: null}` for a revision this repo does not have — a commit
     * message can reference one that was never pushed, or that a rebase
     * orphaned — so the caller can say so instead of selecting a sha that will
     * never load.
     */
    revParse: (req: In<typeof S.RevParseRequest>) => Promise<z.infer<typeof S.RevParseResponse>>;
  };

  workspaces: {
    list: () => Promise<z.infer<typeof S.WorkspaceListResponse>>;
    create: (
      req: In<typeof S.WorkspaceCreateRequest>,
    ) => Promise<z.infer<typeof S.WorkspaceCreateResponse>>;
    open: (
      req?: In<typeof S.WorkspaceOpenRequest>,
    ) => Promise<z.infer<typeof S.WorkspaceOpenResponse>>;
    forget: (req: In<typeof S.WorkspaceForgetRequest>) => Promise<GitOpResult>;
    delete: (req: In<typeof S.WorkspaceDeleteRequest>) => Promise<GitOpResult>;
    rename: (
      req: In<typeof S.WorkspaceRenameRequest>,
    ) => Promise<z.infer<typeof S.WorkspaceRenameResponse>>;
    setMeta: (
      req: In<typeof S.WorkspaceSetMetaRequest>,
    ) => Promise<z.infer<typeof S.WorkspaceSetMetaResponse>>;
    addRepo: (
      req: In<typeof S.WorkspaceAddRepoRequest>,
    ) => Promise<z.infer<typeof S.WorkspaceAddRepoResponse>>;
    removeRepo: (
      req: In<typeof S.WorkspaceRemoveRepoRequest>,
    ) => Promise<z.infer<typeof S.WorkspaceRemoveRepoResponse>>;
    pickIcon: (
      req: In<typeof S.WorkspacePickIconRequest>,
    ) => Promise<z.infer<typeof S.WorkspacePickIconResponse>>;
    onChanged: (handler: (workspaces: WorkspaceDescriptor[]) => void) => Unsubscribe;
  };

  log: {
    /**
     * Start streaming laid-out graph rows. Batches arrive on `onBatch`, tagged
     * with `requestId`; the caller drops batches whose id it no longer wants.
     */
    start: (req: In<typeof S.LogStartRequest>) => Promise<void>;
    cancel: (req: In<typeof S.LogCancelRequest>) => Promise<void>;
    onBatch: (handler: (e: { requestId: string; rows: GraphRow[] }) => void) => Unsubscribe;
    onDone: (handler: (e: z.infer<typeof S.LogDoneEvent>) => void) => Unsubscribe;
  };

  search: {
    start: (req: In<typeof S.SearchStartRequest>) => Promise<z.infer<typeof S.SearchStartResponse>>;
    cancel: (req: In<typeof S.SearchCancelRequest>) => Promise<void>;
    onBatch: (handler: (e: z.infer<typeof S.SearchBatchEvent>) => void) => Unsubscribe;
    onDone: (handler: (e: z.infer<typeof S.SearchDoneEvent>) => void) => Unsubscribe;
  };

  blame: {
    read: (req: In<typeof S.BlameReadRequest>) => Promise<z.infer<typeof S.BlameReadResponse>>;
  };

  status: {
    get: (req: In<typeof S.StatusGetRequest>) => Promise<StatusResult>;
    /**
     * Per-path `+n −n` for the same checkout `get` describes.
     *
     * A path missing from either list changed by nothing on that side — the
     * caller reads absence as zero rather than as "not loaded", which is what
     * lets a row render its counts the moment status arrives.
     */
    counts: (req: In<typeof S.StatusCountsRequest>) => Promise<StatusCounts>;
    /**
     * One commit in full. Resolves `null` when the sha names no commit here —
     * which a linkified reference from a commit message legitimately can.
     */
    commitDetail: (
      req: In<typeof S.CommitDetailRequest>,
    ) => Promise<z.infer<typeof S.CommitDetailResponse> | null>;
    fileDiff: (req: In<typeof S.FileDiffRequest>) => Promise<z.infer<typeof S.FileDiffResponse>>;
    /**
     * A file's diff within a commit. Same response shape as `fileDiff` — one
     * `<DiffView>` renders both — but scoped to a sha rather than the index.
     */
    commitFileDiff: (
      req: In<typeof S.CommitFileDiffRequest>,
    ) => Promise<z.infer<typeof S.FileDiffResponse>>;
    /** A conflicted path's parsed regions — the Studio's read side (Phase 47 Theme D). */
    conflictRegions: (
      req: In<typeof S.ConflictRegionsRequest>,
    ) => Promise<z.infer<typeof S.ConflictRegionsResponse>>;
    /**
     * Whether `git cat-file -e` finds the blob locally — the gate on a pull
     * request's "Fetch to compare" affordance (Phase 26 Theme H).
     */
    blobExists: (
      req: In<typeof S.BlobExistsRequest>,
    ) => Promise<z.infer<typeof S.BlobExistsResponse>>;
    /** Diff stat per commit for a page of visible graph rows (the Diff column). */
    commitStats: (
      req: In<typeof S.CommitStatsRequest>,
    ) => Promise<z.infer<typeof S.CommitStatsResponse>>;
  };

  /**
   * Interactive rebase sequence planner & execution controls.
   */
  rebase: {
    start: (req: In<typeof S.RebaseStartRequest>) => Promise<GitOpResult>;
    continue: (req: In<typeof S.RebaseContinueRequest>) => Promise<GitOpResult>;
    abort: (req: In<typeof S.RebaseAbortRequest>) => Promise<GitOpResult>;
    skip: (req: In<typeof S.RebaseSkipRequest>) => Promise<GitOpResult>;
    status: (
      req: In<typeof S.RebaseStatusRequest>,
    ) => Promise<z.infer<typeof S.RebaseStatusResponse>>;
  };

  /**
   * Configured remotes, with each URL already normalised into a `forge`.
   *
   * Its own group rather than a member of `repos` because it is read on a
   * different cadence: `repos.refs` is re-fetched on every ref event, while
   * remotes change only when someone edits the config.
   */
  remotes: {
    list: (req: In<typeof S.RemotesListRequest>) => Promise<Remote[]>;
    /** Mirror on push (Phase 119 F): is the local forge a second push target of this remote. */
    mirrorPushStatus: (req: In<typeof S.MirrorPushStatusRequest>) => Promise<z.infer<typeof S.MirrorPushStatusResponse>>;
    mirrorPushSet: (req: In<typeof S.MirrorPushSetRequest>) => Promise<GitOpResult>;
  };

  /**
   * The write-side fingerprint's opt-in switch (Phase 78 Theme E) —
   * `Settings ▸ Agents ▸ "Stamp commits with the session"`, per repo.
   *
   * `status` is read straight off disk on every call rather than cached: the
   * switch's checked state must never drift from whether the hook file is
   * actually there, which a user can delete or replace outside the app.
   */
  hooks: {
    status: (req: In<typeof S.HooksStatusRequest>) => Promise<z.infer<typeof S.HooksStatusResponse>>;
    install: (req: In<typeof S.HooksInstallRequest>) => Promise<GitOpResult>;
    uninstall: (req: In<typeof S.HooksUninstallRequest>) => Promise<GitOpResult>;
  };

  /**
   * GitHub, read through the user's own `gh` CLI.
   *
   * Separate from `remotes` even though it is keyed off the same `Forge`,
   * because the two have nothing in common at runtime: `remotes.list` reads
   * `.git/config` in microseconds and changes only when someone edits it,
   * while these spawn a subprocess that talks to the network. Every method
   * fails soft — a machine with no `gh`, or one that is signed out, gets a
   * `cli` reason code and an empty list, never a rejection.
   */
  forge: {
    cliStatus: () => Promise<z.infer<typeof S.ForgeCliStatusResponse>>;
    runs: (req: In<typeof S.ForgeRunsRequest>) => Promise<z.infer<typeof S.ForgeRunsResponse>>;
    pulls: (req: In<typeof S.ForgePullsRequest>) => Promise<z.infer<typeof S.ForgePullsResponse>>;
    issues: (
      req: In<typeof S.ForgeIssuesRequest>,
    ) => Promise<z.infer<typeof S.ForgeIssuesResponse>>;
    /** One issue's metadata — body plus every listing field. */
    issueDetail: (
      req: In<typeof S.ForgeIssueDetailRequest>,
    ) => Promise<z.infer<typeof S.ForgeIssueDetailResponse>>;
    /** One issue's conversation — the same REST path and parser `pullComments` uses. */
    issueComments: (
      req: In<typeof S.ForgeIssueCommentsRequest>,
    ) => Promise<z.infer<typeof S.ForgeIssueCommentsResponse>>;
    /** One run's job/step tree. Served from main's cache once the run is over. */
    runDetail: (
      req: In<typeof S.ForgeRunDetailRequest>,
    ) => Promise<z.infer<typeof S.ForgeRunDetailResponse>>;
    /** A capped log, unless `full` is asked for. Never a silently short one. */
    runLog: (
      req: In<typeof S.ForgeRunLogRequest>,
    ) => Promise<z.infer<typeof S.ForgeRunLogResponse>>;
    /** Workflow definitions, for their file paths. Lazy — see the channel doc. */
    workflows: (
      req: In<typeof S.ForgeWorkflowsRequest>,
    ) => Promise<z.infer<typeof S.ForgeWorkflowsResponse>>;
    /** CI runs for a batch of commits, keyed by sha — the graph's CI column. */
    commitRuns: (
      req: In<typeof S.ForgeCommitRunsRequest>,
    ) => Promise<z.infer<typeof S.ForgeCommitRunsResponse>>;
    /** One PR's metadata — fetched when a pull request is opened, never for a list. */
    pullDetail: (
      req: In<typeof S.ForgePullDetailRequest>,
    ) => Promise<z.infer<typeof S.ForgePullDetailResponse>>;
    /** One PR's diff, parsed in main and capped by bytes. */
    pullFiles: (
      req: In<typeof S.ForgePullFilesRequest>,
    ) => Promise<z.infer<typeof S.ForgePullFilesResponse>>;
    /** One PR's conversation — discussion comments and review submissions, merged. */
    pullComments: (
      req: In<typeof S.ForgePullCommentsRequest>,
    ) => Promise<z.infer<typeof S.ForgePullCommentsResponse>>;
    /** One PR's inline threads, read through GraphQL — see `ForgeReviewThread`. */
    pullThreads: (
      req: In<typeof S.ForgePullThreadsRequest>,
    ) => Promise<z.infer<typeof S.ForgePullThreadsResponse>>;

    /*
      The three writes (Phase 20 Theme E), and the only ones on this bridge.

      They resolve `ForgeWriteResult` rather than rejecting, exactly as the
      reads resolve an envelope: a refused approve belongs beside the button
      that asked for it, not in an unhandled rejection that takes the composer
      and its unsent text with it.
    */
    /** Start a new inline thread on a line of the PR's diff. */
    reviewComment: (
      req: In<typeof S.ForgeReviewCommentRequest>,
    ) => Promise<z.infer<typeof S.ForgeReviewCommentResponse>>;
    /** Reply into an existing inline thread. */
    reviewReply: (
      req: In<typeof S.ForgeReviewReplyRequest>,
    ) => Promise<z.infer<typeof S.ForgeReviewReplyResponse>>;
    /** Mark an inline thread resolved, or reopen it. */
    resolveThread: (
      req: In<typeof S.ForgeResolveThreadRequest>,
    ) => Promise<z.infer<typeof S.ForgeResolveThreadResponse>>;
    /*
      Themes F and G — the verdict, the merge, and the three nudges.

      All six answer `ForgeWriteResult` rather than throwing, so a refused
      approve is a sentence the composer renders beside itself with the typed
      body still in it. See the domain schema's own note.
    */
    /** Approve, request changes, or comment — the verb rides in `event`. */
    pullReview: (
      req: In<typeof S.ForgePullReviewRequest>,
    ) => Promise<z.infer<typeof S.ForgePullReviewResponse>>;
    /** A discussion comment, not a verdict-less review. See the channel doc. */
    pullComment: (
      req: In<typeof S.ForgePullCommentRequest>,
    ) => Promise<z.infer<typeof S.ForgePullCommentResponse>>;
    /** Merge. Confirmed in the renderer before it is ever reached. */
    pullMerge: (
      req: In<typeof S.ForgePullMergeRequest>,
    ) => Promise<z.infer<typeof S.ForgePullMergeResponse>>;
    /** Ask logins for a review — the same call re-asks an existing request. */
    pullRequestReview: (
      req: In<typeof S.ForgePullRequestReviewRequest>,
    ) => Promise<z.infer<typeof S.ForgePullRequestReviewResponse>>;
    /** Draft → ready. One-directional; there is no un-ready here. */
    pullReady: (
      req: In<typeof S.ForgePullReadyRequest>,
    ) => Promise<z.infer<typeof S.ForgePullReadyResponse>>;
    /** Re-run a workflow run, or only its failed jobs. */
    runRerun: (
      req: In<typeof S.ForgeRunRerunRequest>,
    ) => Promise<z.infer<typeof S.ForgeRunRerunResponse>>;
    /*
      Phase 54 Theme G — the two issue writes, and only two. Same envelope
      discipline as the pull-request writes above: `ForgeWriteResult`, never a
      rejection.
    */
    /** A top-level comment on an issue's conversation. */
    issueComment: (
      req: In<typeof S.ForgeIssueCommentRequest>,
    ) => Promise<z.infer<typeof S.ForgeIssueCommentResponse>>;
    /** Close or reopen an issue. */
    issueSetState: (
      req: In<typeof S.ForgeIssueSetStateRequest>,
    ) => Promise<z.infer<typeof S.ForgeIssueSetStateResponse>>;

    /*
      Issue and dependency-link CRUD (Phase 95 Theme D/E) — `IssueDialog`'s
      create/edit/delete and the blocked-by/sub-issue links a future theme
      draws in the project graph. Same envelope discipline as every write
      above: `ForgeWriteResult`/`ForgeIssueCreateResult`/`ForgeLinkWriteResult`,
      never a rejection. `capabilitiesFor(kind).ops` (read by the dialog, not
      enforced here) says which of these a given repo's forge actually
      implements.
    */
    /** Create an issue. Reads it back through `issueDetail` on success. */
    issueCreate: (
      req: In<typeof S.ForgeIssueCreateRequest>,
    ) => Promise<z.infer<typeof S.ForgeIssueCreateResponse>>;
    /** A partial edit — every field optional, an absent one left unchanged. */
    issueEdit: (
      req: In<typeof S.ForgeIssueEditRequest>,
    ) => Promise<z.infer<typeof S.ForgeIssueEditResponse>>;
    /** Delete outright. The blast-radius confirm is the caller's job. */
    issueDelete: (
      req: In<typeof S.ForgeIssueDeleteRequest>,
    ) => Promise<z.infer<typeof S.ForgeIssueDeleteResponse>>;
    /** Add a `blockedBy`/`subIssue` dependency edge between two issues. */
    issuesLink: (
      req: In<typeof S.ForgeIssuesLinkRequest>,
    ) => Promise<z.infer<typeof S.ForgeIssuesLinkResponse>>;
    /** The inverse of `issuesLink`. */
    issuesUnlink: (
      req: In<typeof S.ForgeIssuesUnlinkRequest>,
    ) => Promise<z.infer<typeof S.ForgeIssuesUnlinkResponse>>;

    /*
      Interest-based polling (Phase 84 Theme C). One-way, mirroring
      `pty.subscribe`/`pty.unsubscribe`: the renderer learns of a change from
      `onChanged`, not a return value, and a window's subscriptions are
      dropped automatically when it closes — see `forge-poller.ts`.
    */
    /** Register this window's interest in one `{repoId, kind}` listing. */
    subscribe: (req: In<typeof S.ForgeSubscribeRequest>) => void;
    /** Drop it. Also implied by the window closing. */
    unsubscribe: (req: In<typeof S.ForgeUnsubscribeRequest>) => void;
    /** A poll changed something for `{repoId, kind}` — re-fetch, never a payload. */
    onChanged: (handler: (e: ForgeChangedEvent) => void) => Unsubscribe;
  };

  /**
   * The account registry (Phase 90 Theme B) — its own group rather than a
   * widening of `forge` above, because every method here is repo-agnostic:
   * an account is a machine-wide identity, and every `forge.*` method above
   * takes a `repoId`. Main owns the authoritative copy; every response here
   * is non-secret by schema (`ForgeAccountSchema` has no token field).
   */
  forgeAccounts: {
    /** Every stored account. */
    list: (
      req: In<typeof S.ForgeAccountsRequest>,
    ) => Promise<z.infer<typeof S.ForgeAccountsResponse>>;
    /** Validates against the provider's `whoami` before storing anything —
     *  a rejected token never reaches the vault. */
    add: (req: In<typeof S.ForgeAccountAddRequest>) => Promise<z.infer<typeof S.ForgeAccountAddResponse>>;
    /** Forgets the account and its vaulted token, if any. */
    remove: (
      req: In<typeof S.ForgeAccountRemoveRequest>,
    ) => Promise<z.infer<typeof S.ForgeAccountRemoveResponse>>;
    /** Moves the active-account pointer. Theme C is what makes switching
     *  rescope the repo list and run `gh auth switch`; this call alone only
     *  changes which account Settings ▸ Accounts marks active. */
    switch: (
      req: In<typeof S.ForgeAccountSwitchRequest>,
    ) => Promise<z.infer<typeof S.ForgeAccountSwitchResponse>>;
    /** A placeholder matrix (`'full'` for GitHub, `'none'` elsewhere) until
     *  Theme H builds the real one. */
    capabilities: (
      req: In<typeof S.ForgeCapabilitiesRequest>,
    ) => Promise<z.infer<typeof S.ForgeCapabilitiesResponse>>;
    /** The repos this account can reach — the repo picker's clone-or-open
     *  listing (Theme C). `{ok: false, reason: 'unsupported'}` for every
     *  kind but `github` until Themes E-G land a real adapter. */
    reachableRepos: (
      req: In<typeof S.ForgeAccountReachableReposRequest>,
    ) => Promise<z.infer<typeof S.ForgeAccountReachableReposResponse>>;
  };

  /**
   * GitHub ProjectV2 (Phase 40 Theme A), read through the same `gh` CLI
   * escape hatch as `forge` above and kept as its own group for the same
   * reason it is its own IPC namespace: ProjectV2 is GraphQL-only, served by
   * its own main-side module (`gh-project.ts`), and carries its own narrow
   * write surface — one field value, one item add, nothing else.
   *
   * `setField` and `addItem` resolve `ForgeProjectWriteResult` rather than
   * `ForgeWriteResult`: a missing `project` OAuth scope is a normal outcome
   * this app expects the first time a user opens the view, not a fault, and
   * the envelope's `kind: 'insufficient-scope'` arm is what lets the table
   * render the exact `gh auth refresh -s project` fix in place of the cell
   * that failed to write, rather than a generic error toast.
   */
  forgeProject: {
    /** The ProjectV2 boards visible to the open repo's owner. */
    list: (
      req: In<typeof S.ForgeProjectListRequest>,
    ) => Promise<z.infer<typeof S.ForgeProjectListResponse>>;
    /** One board's field definitions, for the table's columns. */
    fields: (
      req: In<typeof S.ForgeProjectFieldsRequest>,
    ) => Promise<z.infer<typeof S.ForgeProjectFieldsResponse>>;
    /** One board's items, one page at a time — see `nextCursor` on the result. */
    items: (
      req: In<typeof S.ForgeProjectItemsRequest>,
    ) => Promise<z.infer<typeof S.ForgeProjectItemsResponse>>;
    /** `updateProjectV2ItemFieldValue` — the one per-cell write this phase allows. */
    setField: (
      req: In<typeof S.ForgeProjectSetFieldRequest>,
    ) => Promise<z.infer<typeof S.ForgeProjectSetFieldResponse>>;
    /** `addProjectV2ItemById` — attach an existing issue or PR to the board. */
    addItem: (
      req: In<typeof S.ForgeProjectAddItemRequest>,
    ) => Promise<z.infer<typeof S.ForgeProjectAddItemResponse>>;
    /** `clearProjectV2ItemFieldValue` — empty a cell, e.g. dropping a card on "No status". */
    clearField: (
      req: In<typeof S.ForgeProjectClearFieldRequest>,
    ) => Promise<z.infer<typeof S.ForgeProjectClearFieldResponse>>;

    /*
      Board CRUD, drafts and remove-item (Phase 95 Theme D/E) —
      `ProjectDialog`'s create/edit/delete, folded onto the same
      `ForgeProjectWriteResult`/`ForgeProjectCreateResult` envelopes every
      write above already answers.
    */
    /** A new board. */
    create: (
      req: In<typeof S.ForgeProjectCreateRequest>,
    ) => Promise<z.infer<typeof S.ForgeProjectCreateResponse>>;
    /** Rename a board, or close/reopen it. */
    edit: (
      req: In<typeof S.ForgeProjectEditRequest>,
    ) => Promise<z.infer<typeof S.ForgeProjectEditResponse>>;
    /** Delete a board outright. The blast-radius confirm is the caller's job. */
    delete: (
      req: In<typeof S.ForgeProjectDeleteRequest>,
    ) => Promise<z.infer<typeof S.ForgeProjectDeleteResponse>>;
    /** `addProjectV2DraftIssue` — a new draft item with no issue behind it. */
    addDraftItem: (
      req: In<typeof S.ForgeProjectAddDraftItemRequest>,
    ) => Promise<z.infer<typeof S.ForgeProjectAddDraftItemResponse>>;
    /** Remove a row from the board — not the issue/PR it points at. */
    removeItem: (
      req: In<typeof S.ForgeProjectRemoveItemRequest>,
    ) => Promise<z.infer<typeof S.ForgeProjectRemoveItemResponse>>;
  };

  /**
   * The wand (Phase 95 Theme E) — rewrite one issue/project field's text
   * through the roster's cheapest headless CLI. Its own top-level group
   * rather than folded into `forge`: it never touches a forge (the call is
   * local to the CLI), and Theme F's own `ai:planBlueprint` will land beside
   * it here rather than under `forge` or `forgeProject` either.
   */
  ai: {
    /** "Write with AI" on the commit box — read-only, fastest model. */
    commitMessage: (
      req: In<typeof S.AiCommitMessageRequest>,
    ) => Promise<z.infer<typeof S.AiCommitMessageResponse>>;
    improveField: (
      req: In<typeof S.AiImproveFieldRequest>,
    ) => Promise<z.infer<typeof S.AiImproveFieldResponse>>;
    /** Plan with AI (Phase 95 Theme F) — a fresh blueprint, or a re-plan
     *  carrying `existing` back as context. Never touches a forge; the review
     *  sheet's own Confirm is what sequences Theme D's writes afterward. */
    planBlueprint: (
      req: In<typeof S.AiPlanBlueprintRequest>,
    ) => Promise<z.infer<typeof S.AiPlanBlueprintResponse>>;
  };

  /**
   * Hand-offs to the OS.
   *
   * `openExternal` is protocol-restricted in the schema AND re-checked in the
   * handler — see OPEN_EXTERNAL_PROTOCOLS. Resolves `{ok:false}` on a refused
   * URL rather than rejecting, so a bad link in a commit message is a no-op
   * rather than an unhandled rejection in the renderer. `showItemInFolder` is
   * the other hand-off (Phase 24): repo-scoped rather than protocol-scoped,
   * so the jail is `FsRepoScope` plus `fs-scope.ts`'s `confineToRoot` instead
   * of a URL allowlist.
   */
  shell: {
    openExternal: (
      req: In<typeof S.OpenExternalRequest>,
    ) => Promise<z.infer<typeof S.OpenExternalResponse>>;
    /** Reveal a file or folder in the OS file manager (Finder). */
    showItemInFolder: (
      req: In<typeof S.ShowItemInFolderRequest>,
    ) => Promise<z.infer<typeof S.ShowItemInFolderResponse>>;
  };

  /**
   * The system clipboard, write-only.
   *
   * Read is deliberately absent: nothing in the app pastes, and exposing
   * `readText` would let renderer code observe whatever the user last copied
   * anywhere on their machine.
   *
   * Routed through main rather than `navigator.clipboard` because the packaged
   * app is a `file://` origin — see CHANNELS.clipboardWriteText.
   */
  clipboard: {
    writeText: (
      req: In<typeof S.ClipboardWriteTextRequest>,
    ) => Promise<z.infer<typeof S.ClipboardWriteTextResponse>>;
  };

  /**
   * Capture (Phase 113 Theme K): stills, recordings, the global shortcut, the opt-in clipboard history and
   * Send to. Every capture is of a source the user picked; names and paths are main's; bytes are served on
   * `mstudio-file://capture/…`. No channel here reaches the network.
   */
  capture: {
    status: () => Promise<z.infer<typeof S.CaptureStatusResponse>>;
    requestPermission: () => Promise<z.infer<typeof S.CaptureRequestPermissionResponse>>;
    openPermissionSettings: () => Promise<GitOpResult>;
    sources: (req: In<typeof S.CaptureSourcesRequest>) => Promise<z.infer<typeof S.CaptureSourcesResponse>>;
    still: (req: In<typeof S.CaptureStillRequest>) => Promise<z.infer<typeof S.CaptureStillResponse>>;
    regionBegin: (req: In<typeof S.CaptureRegionBeginRequest>) => Promise<z.infer<typeof S.CaptureRegionBeginResponse>>;
    regionPending: () => Promise<z.infer<typeof S.CaptureRegionPendingResponse>>;
    regionFinish: (req: In<typeof S.CaptureRegionFinishRequest>) => Promise<z.infer<typeof S.CaptureRegionFinishResponse>>;
    regionCancel: (req: In<typeof S.CaptureRegionCancelRequest>) => Promise<GitOpResult>;
    recordingArm: (req: In<typeof S.CaptureRecordingArmRequest>) => Promise<GitOpResult>;
    recordingBegin: (
      req: In<typeof S.CaptureRecordingBeginRequest>,
    ) => Promise<z.infer<typeof S.CaptureRecordingBeginResponse>>;
    recordingChunk: (req: In<typeof S.CaptureRecordingChunkRequest>) => Promise<GitOpResult>;
    recordingFinish: (
      req: In<typeof S.CaptureRecordingFinishRequest>,
    ) => Promise<z.infer<typeof S.CaptureRecordingFinishResponse>>;
    recordingAbort: (req: In<typeof S.CaptureRecordingAbortRequest>) => Promise<GitOpResult>;
    list: () => Promise<z.infer<typeof S.CaptureListResponse>>;
    remove: (req: In<typeof S.CaptureDeleteRequest>) => Promise<GitOpResult>;
    reveal: (req: In<typeof S.CaptureRevealRequest>) => Promise<GitOpResult>;
    copy: (req: In<typeof S.CaptureCopyRequest>) => Promise<GitOpResult>;
    setSettings: (req: In<typeof S.CaptureSettingsSetRequest>) => Promise<z.infer<typeof S.CaptureSettingsSetResponse>>;
    clipboard: {
      list: () => Promise<z.infer<typeof S.CaptureClipboardListResponse>>;
      copy: (req: In<typeof S.CaptureClipboardCopyRequest>) => Promise<GitOpResult>;
      remove: (req: In<typeof S.CaptureClipboardDeleteRequest>) => Promise<GitOpResult>;
      clear: () => Promise<GitOpResult>;
    };
    attachment: (req: In<typeof S.CaptureAttachmentRequest>) => Promise<z.infer<typeof S.CaptureAttachmentResponse>>;
    sendToCreator: (
      req: In<typeof S.CaptureSendToCreatorRequest>,
    ) => Promise<z.infer<typeof S.CaptureSendToCreatorResponse>>;
    /** Slice 2: a region on the desktop-wide overlay, or the same frozen frame for the in-view picker. */
    regionStart: () => Promise<z.infer<typeof S.CaptureRegionStartResponse>>;
    /** Midnite Capture: opens this capture in Midnite Studio (a `midnite-studio://capture` link main builds). */
    openInStudio: (req: In<typeof S.CaptureOpenInStudioRequest>) => Promise<GitOpResult>;
    /** Studio: imports a capture Midnite Capture took, by id, from that app's own captures directory. */
    importFromApp: (req: In<typeof S.CaptureImportRequest>) => Promise<z.infer<typeof S.CaptureImportResponse>>;
    onChanged: (handler: (event: z.infer<typeof S.CaptureChangedPayload>) => void) => Unsubscribe;
  };

  /** Run a Guard sweep now. Resolves once it has finished; `ok: false` carries why it did not run (Phase 122 Theme H). */
  guardSweepNow: () => Promise<{ ok: boolean; message?: string }>;
  /** Forget every visited origin kept for Guard's sites check, on disk too (Phase 122 Theme E). */
  guardClearBrowserHistory: () => Promise<{ ok: boolean }>;

  /**
   * Vanguard (Phase 120): the findings ledger (list, set status, act) and the sensor host (state, run now,
   * settings). `onChanged` fires on either, carrying nothing; re-fetch. Findings are the wire shape only:
   * evidence and remediation are typed, never a shell string.
   */
  vanguard: {
    findings: {
      list: (req: In<typeof S.SecurityFindingsListRequest>) => Promise<z.infer<typeof S.SecurityFindingsListResponse>>;
      setStatus: (req: In<typeof S.SecurityFindingsSetStatusRequest>) => Promise<z.infer<typeof S.SecurityFindingsSetStatusResponse>>;
      act: (req: In<typeof S.SecurityFindingsActRequest>) => Promise<z.infer<typeof S.SecurityFindingsActResponse>>;
      /** What `act` would touch, computed now, for the blast-radius confirm (Phase 120 Theme H). */
      preview: (req: In<typeof S.SecurityFindingsActRequest>) => Promise<z.infer<typeof S.SecurityFindingsActPreviewResponse>>;
      onChanged: (handler: () => void) => Unsubscribe;
    };
    sensors: () => Promise<z.infer<typeof S.VanguardSensorsResponse>>;
    runSensor: (req: In<typeof S.VanguardSensorRunRequest>) => Promise<GitOpResult>;
    settings: () => Promise<z.infer<typeof S.VanguardSettingsGetResponse>>;
    setSettings: (req: In<typeof S.VanguardSettingsSetRequest>) => Promise<z.infer<typeof S.VanguardSettingsGetResponse>>;
    /** The view was opened: in Studio the first time lets the enabled sensors start. */
    viewOpened: () => Promise<z.infer<typeof S.VanguardSensorsResponse>>;
    openQuarantine: () => Promise<GitOpResult>;
    /** A finding paused an agent session (Phase 120 Theme G): the modal's prompt arrives in every window. */
    onAgentPaused: (handler: (prompt: z.infer<typeof S.AgentPausePromptSchema>) => void) => Unsubscribe;
    /** Answer that modal: resume the session or kill it. `false` when it was already answered. */
    resolveAgentPause: (req: In<typeof S.AgentPauseResolveRequest>) => Promise<boolean>;
    /** The quarantine list and which response actions this app cannot run (Phase 120 Theme H). */
    responseState: () => Promise<z.infer<typeof S.VanguardResponseStateResponse>>;
    /** The network sensor's last snapshot of outbound connections (Network tab). */
    connections: () => Promise<z.infer<typeof S.VanguardConnectionsResponse>>;
    /** Malware scanning (Phase 120 Theme F): engine availability and one on-demand scan. */
    malware: {
      status: () => Promise<z.infer<typeof S.VanguardMalwareStatus>>;
      scan: (req: In<typeof S.VanguardScanRequest>) => Promise<GitOpResult<z.infer<typeof S.MalwareScanSummarySchema>>>;
      /** Stop the running scan (a no-op when none is running). Detections found so far are kept. */
      cancel: () => Promise<GitOpResult>;
    };
    /** Global cyberattack map feeds (main-process aggregator + disk cache). */
    cyberThreats: {
      get: () => Promise<z.infer<typeof S.CyberThreatSnapshotResultSchema>>;
      refresh: () => Promise<z.infer<typeof S.CyberThreatSnapshotResultSchema>>;
      onChanged: (handler: () => void) => Unsubscribe;
    };
    onChanged: (handler: () => void) => Unsubscribe;
  };

  /** Mutating operations. None of these reject — they resolve to a GitOpResult. */
  ops: {
    checkout: (req: In<typeof S.CheckoutRequest>) => Promise<GitOpResult>;
    branchCreate: (req: In<typeof S.BranchCreateRequest>) => Promise<GitOpResult>;
    branchDelete: (req: In<typeof S.BranchDeleteRequest>) => Promise<GitOpResult>;
    branchRename: (req: In<typeof S.BranchRenameRequest>) => Promise<GitOpResult>;
    tagCreate: (req: In<typeof S.TagCreateRequest>) => Promise<GitOpResult>;
    merge: (req: In<typeof S.MergeRequest>) => Promise<GitOpResult>;
    rebase: (req: In<typeof S.RebaseRequest>) => Promise<GitOpResult>;
    cherryPick: (req: In<typeof S.CherryPickRequest>) => Promise<GitOpResult>;
    reset: (req: In<typeof S.ResetRequest>) => Promise<GitOpResult>;
    stage: (req: In<typeof S.StageRequest>) => Promise<GitOpResult>;
    unstage: (req: In<typeof S.UnstageRequest>) => Promise<GitOpResult>;
    discard: (req: In<typeof S.DiscardRequest>) => Promise<GitOpResult>;
    conflictResolveWholeFile: (
      req: In<typeof S.ConflictResolveWholeFileRequest>,
    ) => Promise<GitOpResult>;
    conflictApplyHunk: (req: In<typeof S.ApplyConflictHunkRequest>) => Promise<GitOpResult>;
    commit: (req: In<typeof S.CommitRequest>) => Promise<GitOpResult>;
    fetch: (req: In<typeof S.FetchRequest>) => Promise<GitOpResult>;
    pull: (req: In<typeof S.PullRequest>) => Promise<GitOpResult>;
    push: (req: In<typeof S.PushRequest>) => Promise<GitOpResult>;
    abort: (req: In<typeof S.AbortRequest>) => Promise<GitOpResult>;
    continue: (req: In<typeof S.ContinueRequest>) => Promise<GitOpResult>;
    blastRadius: (
      req: In<typeof S.BlastRadiusRequest>,
    ) => Promise<z.infer<typeof S.BlastRadiusResponse>>;
  };

  /** `git stash`. Read and write share one group — the domain is too small
   *  to split the way `repos`/`ops` are. */
  stash: {
    list: (req: In<typeof S.StashListRequest>) => Promise<StashEntry[]>;
    push: (req: In<typeof S.StashPushRequest>) => Promise<GitOpResult>;
    pop: (req: In<typeof S.StashPopRequest>) => Promise<GitOpResult>;
    apply: (req: In<typeof S.StashApplyRequest>) => Promise<GitOpResult>;
    /** Its own result type — a drop carries the sha it just made unreachable. */
    drop: (req: In<typeof S.StashDropRequest>) => Promise<StashDropResult>;
    branch: (req: In<typeof S.StashBranchRequest>) => Promise<GitOpResult>;
    /** Restore a dropped stash from its captured sha (Phase 22 Theme H's undo). */
    store: (req: In<typeof S.StashStoreRequest>) => Promise<GitOpResult>;
    /** A stash entry's three-part file list (Phase 22 Theme D). `null` for a stale selector. */
    detail: (
      req: In<typeof S.StashDetailRequest>,
    ) => Promise<z.infer<typeof S.StashDetailResponse>>;
    /** One file's hunks within one part of a stash entry (Phase 22 Theme D). */
    diff: (req: In<typeof S.StashDiffRequest>) => Promise<z.infer<typeof S.StashDiffResponse>>;
  };

  reflog: {
    /** Newest first — see `ReflogEntrySchema` for why `at` isn't a commit date. */
    list: (req: In<typeof S.ReflogListRequest>) => Promise<ReflogEntry[]>;
  };

  pty: {
    create: (req: In<typeof S.PtyCreateRequest>) => Promise<z.infer<typeof S.PtyCreateResponse>>;
    input: (req: In<typeof S.PtyInputRequest>) => void;
    resize: (req: In<typeof S.PtyResizeRequest>) => void;
    kill: (req: In<typeof S.PtyKillRequest>) => void;
    /** The current ring-buffer contents for a live pty — see the channel's own doc. */
    snapshot: (
      req: In<typeof S.PtySnapshotRequest>,
    ) => Promise<z.infer<typeof S.PtySnapshotResponse>>;
    /**
     * Subscribe THIS window to one pty's output (Phase 55) — `ptyData`/`ptyExit`
     * otherwise reach only the main window. A popout terminal calls this once
     * per session it renders; `unsubscribe` on unmount.
     */
    subscribe: (req: In<typeof S.PtySubscribeRequest>) => void;
    unsubscribe: (req: In<typeof S.PtyUnsubscribeRequest>) => void;
    /**
     * Terminal output. Bytes cross the boundary as a `Uint8Array` via structured
     * clone — no base64 round-trip (the app is in-process; only a WebSocket path
     * would need one), so xterm gets the raw bytes and multi-byte UTF-8 split
     * across chunks stays intact.
     */
    onData: (handler: (e: { ptyId: string; data: Uint8Array }) => void) => Unsubscribe;
    onExit: (handler: (e: z.infer<typeof S.PtyExitEvent>) => void) => Unsubscribe;
    /**
     * An agent started or quit inside a pty, from main's own process probe.
     *
     * Fires on a change only. `agentId: null` means main looked and recognised
     * nothing — see {@link S.PtyAgentChangedEvent} for why that is a different
     * thing from never having been told.
     */
    onAgentChanged: (handler: (e: z.infer<typeof S.PtyAgentChangedEvent>) => void) => Unsubscribe;
    /** The pty's foreground: on a change, and again after each probe at a prompt — see the channel's doc. */
    onCommandChanged: (
      handler: (e: z.infer<typeof S.PtyCommandChangedEvent>) => void,
    ) => Unsubscribe;
    /**
     * A live pty's guessed activity changed — see {@link S.PtyActivityEvent}.
     * Mounted per session and does not unmount with the terminal panel.
     */
    onActivity: (handler: (e: z.infer<typeof S.PtyActivityEvent>) => void) => Unsubscribe;
  };

  /**
   * The durable half of the terminal — session rows and their scrollback.
   *
   * Separate from `pty` because a session outlives every process it ever ran:
   * `list()` returns rows that have no pty at all until the user revives them.
   */
  terminal: {
    list: () => Promise<z.infer<typeof S.TerminalListResponse>>;
    save: (req: In<typeof S.TerminalSaveRequest>) => void;
    forget: (req: In<typeof S.TerminalForgetRequest>) => void;
    reorder: (req: In<typeof S.TerminalReorderRequest>) => void;
    /** Re-adopt every live broker session and recover the rows `terminals.json` lost. */
    recoverDetached: () => Promise<z.infer<typeof S.TerminalRecoverDetachedResponse>>;
    /** End sessions by id (kill + archive), for callers outside the panel; re-read the list after. */
    endSessions: (req: In<typeof S.TerminalEndSessionsRequest>) => Promise<z.infer<typeof S.TerminalEndSessionsResponse>>;
    /** End every session still running in a previous build's broker. */
    endPreviousBuild: () => Promise<z.infer<typeof S.TerminalEndSessionsResponse>>;
    /** Read-only tabs main streams into (a Guardian action's live run). There is no input call, by design. */
    output: {
      list: () => Promise<z.infer<typeof S.TerminalOutputListResponse>>;
      snapshot: (req: In<typeof S.TerminalOutputRequest>) => Promise<z.infer<typeof S.TerminalOutputSnapshotResponse>>;
      close: (req: In<typeof S.TerminalOutputRequest>) => void;
      onOpened: (handler: (event: z.infer<typeof S.TerminalOutputOpenedEvent>) => void) => () => void;
      onData: (handler: (event: z.infer<typeof S.TerminalOutputDataEvent>) => void) => () => void;
      onEnded: (handler: (event: z.infer<typeof S.TerminalOutputEndedEvent>) => void) => () => void;
    };
  };

  /**
   * The sessions you closed (Phase 67) — the archive `terminal.forget` now
   * writes into instead of deleting.
   *
   * Read-only apart from `purge`: an ending is recorded in main, where it is
   * observed, so there is nothing here for the renderer to append. `transcript`
   * is its own call rather than bytes on `history()` for the reason
   * `pty.snapshot` is separate from `terminal.list` — the list answers once for
   * every record, a transcript is fetched for exactly one.
   */
  /** Local history housekeeping and the at-rest note (Phase 115 Theme B). */
  privacy: {
    historyStats: () => Promise<z.infer<typeof S.PrivacyHistoryStatsResponse>>;
    clearHistory: () => Promise<z.infer<typeof S.PrivacyHistoryClearResponse>>;
    fileVault: () => Promise<z.infer<typeof S.PrivacyFileVaultResponse>>;
    openFileVault: () => Promise<void>;
  };

  /** Settings ▸ Permissions: what macOS reports for this build, read without prompting. */
  permissions: {
    status: () => Promise<z.infer<typeof S.PermissionsStatusResponse>>;
    openPane: (req: In<typeof S.PermissionsPaneRequest>) => Promise<GitOpResult>;
    /** `tccutil reset` for this app's bundle id only; the renderer confirms first. */
    reset: (req: In<typeof S.PermissionsResetRequest>) => Promise<GitOpResult>;
    /** Quit and reopen, so the next use re-asks macOS with the current signature. */
    relaunch: () => Promise<void>;
  };

  /** A switched-off feature's on-disk data, for Settings ▸ Features' delete (Phase 135 Theme F). */
  features: {
    describeData: (req: In<typeof S.FeatureDataRequest>) => Promise<z.infer<typeof S.FeatureDataDescribeResponse>>;
    deleteData: (req: In<typeof S.FeatureDataRequest>) => Promise<z.infer<typeof S.FeatureDataDeleteResponse>>;
  };

  sessions: {
    history: () => Promise<z.infer<typeof S.SessionsHistoryResponse>>;
    transcript: (
      req: In<typeof S.SessionsTranscriptRequest>,
    ) => Promise<z.infer<typeof S.SessionsTranscriptResponse>>;
    purge: (req: In<typeof S.SessionsPurgeRequest>) => Promise<void>;
    conversationId: (
      req: In<typeof S.SessionsConversationIdRequest>,
    ) => Promise<z.infer<typeof S.SessionsConversationIdResponse>>;
    /** Switch a unified agent session between Chat and Terminal views (Phase 146). */
    switchView?: (
      req: In<typeof S.SessionSwitchViewRequest>,
    ) => Promise<z.infer<typeof S.SessionSwitchViewResponse>>;
  };

  /**
   * Notes on disk under userData (Phase 86 Theme F).
   */
  notes: {
    list: (req?: In<typeof S.NotesListRequest>) => Promise<z.infer<typeof S.NotesListResponse>>;
    save: (req: In<typeof S.NotesSaveRequest>) => void;
    delete: (req: In<typeof S.NotesDeleteRequest>) => void;
    reorder: (req: In<typeof S.NotesReorderRequest>) => void;
    reviewDue: (req: In<typeof S.NotesReviewDueRequest>) => Promise<z.infer<typeof S.NotesReviewDueResponse>>;
    reviewGrade: (req: In<typeof S.NotesReviewGradeRequest>) => Promise<z.infer<typeof S.NotesReviewGradeResponse>>;
    capture: (req: In<typeof S.NotesCaptureRequest>) => Promise<z.infer<typeof S.NotesCaptureResponse>>;
    /** Notes unit C: store a pasted/dropped/picked image or video; never throws, answers an envelope. */
    saveAsset: (req: In<typeof S.NotesSaveAssetRequest>) => Promise<z.infer<typeof S.NotesSaveAssetResponse>>;
  };

  /**
   * Prompt templates (Phase 110 Theme A): a repository's `.midnite/prompts/` and the app-wide
   * user library. Saves and deletes answer the `GitOpResult` envelope and never throw.
   */
  prompts: {
    list: (req?: In<typeof S.PromptsListRequest>) => Promise<z.infer<typeof S.PromptsListResponse>>;
    save: (req: In<typeof S.PromptsSaveRequest>) => Promise<z.infer<typeof S.PromptsSaveResponse>>;
    delete: (req: In<typeof S.PromptsDeleteRequest>) => Promise<z.infer<typeof S.PromptsDeleteResponse>>;
    /** One-shot read of HEAD's newest commits for `{{repo.log}}`; never the shared log stream. */
    history: (req: In<typeof S.PromptsHistoryRequest>) => Promise<z.infer<typeof S.PromptsHistoryResponse>>;
  };

  /**
   * The embedded browser engine (Phase 32) — one `WebContentsView` per tab,
   * owned by main's `browser-service.ts`. Chrome state (nav, title, favicon,
   * loading) arrives on the single `onEvent` push rather than per-kind
   * events, since the events vary in payload shape per tab rather than per
   * subsystem — see {@link S.BrowserEventPayload}.
   */
  browser: {
    create: (
      req: In<typeof S.BrowserCreateRequest>,
    ) => Promise<z.infer<typeof S.BrowserCreateResponse>>;
    close: (req: In<typeof S.BrowserCloseRequest>) => void;
    navigate: (req: In<typeof S.BrowserNavigateRequest>) => void;
    back: (req: In<typeof S.BrowserBackRequest>) => void;
    forward: (req: In<typeof S.BrowserForwardRequest>) => void;
    reload: (req: In<typeof S.BrowserReloadRequest>) => void;
    stop: (req: In<typeof S.BrowserStopRequest>) => void;
    setBounds: (req: In<typeof S.BrowserSetBoundsRequest>) => void;
    setVisible: (req: In<typeof S.BrowserSetVisibleRequest>) => void;
    activate: (req: In<typeof S.BrowserActivateRequest>) => void;
    devtools: (req: In<typeof S.BrowserDevtoolsRequest>) => void;
    find: (req: In<typeof S.BrowserFindRequest>) => void;
    findStop: (req: In<typeof S.BrowserFindStopRequest>) => void;
    /** Wipes the `persist:browser` partition's storage and cache. */
    clearData: () => Promise<z.infer<typeof S.BrowserClearDataResponse>>;
    /** An absolute factor, not a delta — see {@link S.BrowserZoomRequest}. */
    zoom: (req: In<typeof S.BrowserZoomRequest>) => void;
    /**
     * Is a dev server listening on this loopback port? A hint for the new-tab
     * page and `browser.openDevServer`; nothing navigates on the answer.
     */
    devServerProbe: (
      req: In<typeof S.BrowserDevServerProbeRequest>,
    ) => Promise<z.infer<typeof S.BrowserDevServerProbeResponse>>;
    /** Phase 84 Theme F — "Keep awake", opting one tab out of idle discard. */
    setKeepAwake: (req: In<typeof S.BrowserSetKeepAwakeRequest>) => void;
    /** Phase 84 Theme F — the idle-discard threshold; pushed on mount and on change. */
    setDiscardMs: (req: In<typeof S.BrowserSetDiscardMsRequest>) => void;
    /** Responds to a pending in-tab permission prompt (Phase 117 Theme B). */
    respondPermission: (req: In<typeof S.BrowserPermissionResponseRequest>) => void;
    /** Lists every remembered site permission (Phase 117 Theme B). */
    permissionsList: () => Promise<z.infer<typeof S.BrowserPermissionsListResponse>>;
    /** Revokes one remembered site permission (Phase 117 Theme B). */
    permissionRevoke: (req: In<typeof S.BrowserPermissionRevokeRequest>) => Promise<void>;
    /** Resets all remembered site permissions (Phase 117 Theme B). */
    permissionsReset: () => Promise<void>;
    /** Toggles Chromium spellcheck on the browser partition (Phase 117 Theme B). */
    setSpellcheck: (req: In<typeof S.BrowserSetSpellcheckRequest>) => void;
    /** Site-safety switches — interstitial proceed + reputation feeds (Phase 117 Theme C). */
    setSiteSafety: (req: In<typeof S.BrowserSetSiteSafetyRequest>) => void;
    /** "Proceed for this session" past an interstitial; main re-checks the switch (Phase 117 Theme C). */
    proceedSite: (req: In<typeof S.BrowserProceedSiteRequest>) => void;
    /** Phase 117 Theme D — downloads opt-in and quarantine folder. */
    setDownloads: (req: In<typeof S.BrowserSetDownloadsRequest>) => void;
    /** Phase 117 Theme D — answers a download confirm. */
    respondDownload: (req: In<typeof S.BrowserDownloadResponseRequest>) => void;
    /** Phase 117 Theme E — tracker, cookie, referrer and UA switches. */
    setPrivacy: (req: In<typeof S.BrowserSetPrivacyRequest>) => void;
    /** Phase 117 Theme E — per-site protection exception. */
    setTrackerException: (req: In<typeof S.BrowserTrackerSiteExceptionRequest>) => void;
    /** Phase 117 Theme G — starts an agent session on a tab with an origin allowlist. */
    agentStart: (req: In<typeof S.BrowserAgentStartRequest>) => Promise<z.infer<typeof S.BrowserAgentStartResponse>>;
    /** Phase 117 Theme G — the user takes the wheel back. */
    agentStop: (req: In<typeof S.BrowserAgentStopRequest>) => void;
    /** Phase 117 Theme G — one agent tool call; resolves once any `needsUser` pause is answered. */
    agentTool: (req: In<typeof S.BrowserAgentToolRequest>) => Promise<z.infer<typeof S.BrowserAgentToolResponse>>;
    /** Phase 117 Theme G — answers the agent-session bar's question. */
    agentRespond: (req: In<typeof S.BrowserAgentRespondRequest>) => void;
    /** Phase 117 Theme G — the ClickFix bar's "Clear clipboard". */
    clearClipboard: (req: In<typeof S.BrowserClipboardClearRequest>) => void;
    /** Phase 117 Theme G — the ClickFix watch switch. */
    setClipboardWatch: (req: In<typeof S.BrowserSetClipboardWatchRequest>) => void;
    onEvent: (handler: (e: z.infer<typeof S.BrowserEventPayload>) => void) => Unsubscribe;
  };

  /**
   * The third-party apps rail (Phase 83 Themes A/B) — one `WebContentsView`
   * per enabled app, each in its own `persist:app-<id>` partition, owned by
   * main's `web-apps-service.ts`. Detach/re-dock reuse `window.detach`/
   * `window.dock`/`window.focusRole` above against the three literal
   * `apps-*` `PanelWindowRole`s (Theme D) rather than inventing app-specific
   * verbs — this namespace only ever turns a view on/off and resizes it.
   */
  webApps: {
    /** Constructs the view if needed, and shows it. */
    enable: (req: In<typeof S.WebAppsEnableRequest>) => Promise<z.infer<typeof S.WebAppsEnableResponse>>;
    /** Tears down the view only — the partition's on-disk session data survives. */
    disable: (req: In<typeof S.WebAppsDisableRequest>) => void;
    /** Fires every resize frame, same as `browser.setBounds` — no round trip. */
    setBounds: (req: In<typeof S.WebAppsSetBoundsRequest>) => void;
    /**
     * Which enabled app is on top in the flyout (Theme C) — only one view is
     * ever attached-and-visible per window, mirroring `browser.activate`.
     * `id: null` hides every app in the (main) window: the flyout closing
     * with no other app taking its place.
     */
    activate: (req: In<typeof S.WebAppsActivateRequest>) => void;
    /**
     * Which partitions hold a sign-in (Phase 113 Theme J slice 3): cookie counts and the sites they
     * belong to — never a cookie value, a token or the partition's storage.
     */
    signIns: (req: In<typeof S.WebAppsSignInsRequest>) => Promise<z.infer<typeof S.WebAppsSignInsResponse>>;
    /** Clears one app's partition storage — the user signs out of it there. Confirmed by the caller. */
    signOut: (req: In<typeof S.WebAppsSignOutRequest>) => Promise<z.infer<typeof S.WebAppsSignOutResponse>>;
  };

  /** Built-in agents merged with the user's `agents.json`, plus the Claude CLI. */
  agent: {
    list: () => Promise<z.infer<typeof S.AgentListResponse>>;
    /** Force an install re-probe, bypassing the TTL. Answers with the fresh snapshot. */
    recheck: () => Promise<z.infer<typeof S.AgentStatusEvent>>;
    /** The install probe started, answered or failed. */
    onStatus: (handler: (e: z.infer<typeof S.AgentStatusEvent>) => void) => Unsubscribe;
    /** Installed version + install method; `installed: false` when absent. */
    claudeInfo: () => Promise<z.infer<typeof S.ClaudeInfoResponse>>;
    /** Runs the update to completion; output streams on `onClaudeUpdateData`. */
    claudeUpdate: () => Promise<z.infer<typeof S.ClaudeUpdateResponse>>;
    onClaudeUpdateData: (
      handler: (e: z.infer<typeof S.ClaudeUpdateDataEvent>) => void,
    ) => Unsubscribe;
    revealPath: (req: In<typeof S.AgentRevealPathRequest>) => Promise<z.infer<typeof S.AgentRevealPathResponse>>;
  };

  /**
   * Custom agents (Phase 154) — global profiles in one user-level file. Every
   * answer is a `GitOpResult` envelope; `save` returns `saved | conflict`
   * inside `ok`, and `prepareLaunch` builds the whole typed line (Studio only).
   */
  agentProfile: {
    list: () => Promise<z.infer<typeof S.AgentProfileListResponse>>;
    save: (req: In<typeof S.AgentProfileSaveRequest>) => Promise<z.infer<typeof S.AgentProfileSaveResponse>>;
    delete: (req: In<typeof S.AgentProfileDeleteRequest>) => Promise<GitOpResult>;
    export: (req: In<typeof S.AgentProfileExportRequest>) => Promise<z.infer<typeof S.AgentProfileExportResponse>>;
    import: () => Promise<z.infer<typeof S.AgentProfileImportResponse>>;
    prepareLaunch: (
      req: In<typeof S.AgentProfilePrepareLaunchRequest>,
    ) => Promise<z.infer<typeof S.AgentProfilePrepareLaunchResponse>>;
  };

  /**
   * Agent councils (Phase 34) — global, not per-repo. A member's or the
   * synthesizer's live output is read through the existing `pty.onData` /
   * `pty.onExit` / `pty.snapshot` above, filtered by the `ptyId` a running
   * `run.get` answer carries — there is no separate council event channel.
   */
  council: {
    list: () => Promise<z.infer<typeof S.CouncilListResponse>>;
    get: (req: In<typeof S.CouncilGetRequest>) => Promise<z.infer<typeof S.CouncilGetResponse>>;
    create: (
      req: In<typeof S.CouncilCreateRequest>,
    ) => Promise<z.infer<typeof S.CouncilCreateResponse>>;
    updateMembers: (
      req: In<typeof S.CouncilUpdateMembersRequest>,
    ) => Promise<z.infer<typeof S.CouncilUpdateMembersResponse>>;
    remove: (req: In<typeof S.CouncilRemoveRequest>) => Promise<GitOpResult>;
    recommend: (
      req: In<typeof S.CouncilRecommendRequest>,
    ) => Promise<z.infer<typeof S.CouncilRecommendResponse>>;
    generate: (
      req: In<typeof S.CouncilGenerateRequest>,
    ) => Promise<z.infer<typeof S.CouncilGenerateResponse>>;
    run: {
      start: (
        req: In<typeof S.CouncilRunStartRequest>,
      ) => Promise<z.infer<typeof S.CouncilRunStartResponse>>;
      get: (
        req: In<typeof S.CouncilRunGetRequest>,
      ) => Promise<z.infer<typeof S.CouncilRunGetResponse>>;
      list: (
        req: In<typeof S.CouncilRunListRequest>,
      ) => Promise<z.infer<typeof S.CouncilRunListResponse>>;
      skipMember: (req: In<typeof S.CouncilRunSkipMemberRequest>) => Promise<GitOpResult>;
      retryMember: (req: In<typeof S.CouncilRunRetryMemberRequest>) => Promise<GitOpResult>;
      cancel: (req: In<typeof S.CouncilRunCancelRequest>) => Promise<GitOpResult>;
      continue: (
        req: In<typeof S.CouncilRunContinueRequest>,
      ) => Promise<z.infer<typeof S.CouncilRunContinueResponse>>;
    };
  };

  /**
   * FAB loop run history (Phase 35). `start` announces a run the renderer just
   * launched; its END belongs to main — the pty exit finalises the record, so
   * a reloaded renderer cannot lose an `endedAt`. `onChanged` carries nothing:
   * the list is capped-small, so consumers just re-fetch it.
   */
  /**
   * The suite-prefs file (Phase 123 Theme L.1): preferences every suite app shares, in
   * `<appData>/Midnite Runtime/suite-prefs.json`. `get` always answers every group (defaults
   * filled); `stored` names the groups the file actually holds. `set` replaces one group whole.
   * `onChanged` fires on this app's own writes and on another app's, seen through a file watch.
   */
  suitePrefs: {
    get: () => Promise<SuitePrefsSnapshot>;
    set: (req: SuitePrefsSetRequest) => Promise<SuitePrefsSetResponse>;
    onChanged: (handler: (snapshot: SuitePrefsSnapshot) => void) => Unsubscribe;
  };

  /** Science notebooks (Phase 126). Optional, like `suiteLink`: only the Science host carries it (Decision 4). */
  science?: ScienceBridge;

  /** Health logs, foods and plans (Phase 128). Optional, like `science?`: only the Health host carries it. */
  health?: HealthBridge;

  /** Midnite Git's dashboard and mirror picker (Phase 119 Theme C). Optional: only a host mounting forge-host's views carries it. */
  forgeHost?: ForgeHostBridge;

  /** Simulator scenarios (Phase 127). Optional, like `science?`: only a host mounting the Simulator module carries it. */
  simulator?: SimulatorBridge;

  /** Double-entry books (Phase 129). Optional: only a host mounting the Accountant module carries it. */
  ledger?: LedgerBridge;

  /**
   * Where a launcher link asked this host to land (module and/or view). `take` hands over, once, what
   * arrived before the renderer mounted; `onOpen` fires for a link that reaches the running host.
   * Optional: only the suite hosts carry it (`registerSuiteMain`); Studio has its own link path.
   */
  suiteLink?: {
    take: () => Promise<SuiteLinkLanding | null>;
    onOpen: (handler: (landing: SuiteLinkLanding) => void) => Unsubscribe;
  };

  /**
   * This suite app's own release notes (Phase 131 Theme E). Optional, like `suiteLink`: only the suite hosts carry
   * it (`registerSuiteMain`); Studio reads its notes through `update.releaseNotes`.
   */
  suiteReleaseNotes?: {
    get: (req: In<typeof S.SuiteReleaseNotesRequest>) => Promise<z.infer<typeof S.ReleaseNotesResponse>>;
  };

  /**
   * Read-only repository list from the shared runtime directory (`registerSuiteMain`), used by suite app
   * titlebar breadcrumbs when the host does not mount its own `repos` slice.
   */
  suiteRepos?: {
    list: () => Promise<RepoDescriptor[]>;
  };

  loopRuns: {
    list: () => Promise<z.infer<typeof S.LoopRunsListResponse>>;
    start: (
      req: In<typeof S.LoopRunStartRequest>,
    ) => Promise<z.infer<typeof S.LoopRunStartResponse>>;
    stop: (req: In<typeof S.LoopRunStopRequest>) => Promise<z.infer<typeof S.LoopRunStopResponse>>;
    onChanged: (handler: () => void) => Unsubscribe;
  };

  /**
   * Phase 94 Theme C: the loop driver. `arm` makes this window the loop's session host; main runs
   * the cadence and sends `onIteration` for each fresh session it wants started.
   */
  loopDriver: {
    arm: (req: In<typeof S.LoopDriverArmRequest>) => Promise<z.infer<typeof S.LoopDriverArmResponse>>;
    disarm: (req: In<typeof S.LoopDriverDisarmRequest>) => Promise<z.infer<typeof S.LoopDriverDisarmResponse>>;
    state: () => Promise<z.infer<typeof S.LoopDriverStateResponse>>;
    onIteration: (handler: (event: LoopDriverIterationEvent) => void) => Unsubscribe;
    onChanged: (handler: () => void) => Unsubscribe;
  };

  /**
   * Phase 94 Theme D: the loop, council, workflow and session ledgers as one read-only list. `onChanged`
   * pings when any of them changes; the consumer re-fetches.
   */
  runs: {
    list: (req: In<typeof S.RunsListRequest>) => Promise<z.infer<typeof S.RunsListResponse>>;
    get: (req: In<typeof S.RunsGetRequest>) => Promise<z.infer<typeof S.RunsGetResponse>>;
    /** Phase 94 Theme G: the run's footprint on the repo's knowledge graph. */
    footprint: (req: In<typeof S.RunsFootprintRequest>) => Promise<z.infer<typeof S.RunsFootprintResponse>>;
    onChanged: (handler: () => void) => Unsubscribe;
  };

  /** Local CI with `act` (Phase 119 Theme D): probe, list a repo's workflows, run one job, cancel. */
  act: {
    status: () => Promise<GitOpResult<ActStatus>>;
    workflows: (req: { repoId: string }) => Promise<GitOpResult<{ workflows: ActWorkflow[] }>>;
    run: (req: { repoId: string; workflow: string; job: string; runId?: string; event?: string }) => Promise<GitOpResult<ActRunResult>>;
    cancel: (req: { runId: string }) => Promise<GitOpResult>;
    onLog: (handler: (e: ActLogEvent) => void) => Unsubscribe;
  };
  /**
   * Chats — conversations with the roster's agent CLIs and local Ollama models.
   * Stored and run in main; `send` resolves once the turn has STARTED and its
   * text arrives on `onEvent`. Changes an agent makes in `edit` mode come back
   * as a change set the renderer reviews through `changeDiffs` and
   * `resolveChanges` — nothing lands in the working tree before an accept.
   */
  chats: {
    list: () => Promise<z.infer<typeof S.ChatsListResponse>>;
    get: (req: In<typeof S.ChatsGetRequest>) => Promise<z.infer<typeof S.ChatsGetResponse>>;
    create: (req: In<typeof S.ChatsCreateRequest>) => Promise<z.infer<typeof S.ChatsCreateResponse>>;
    update: (req: In<typeof S.ChatsUpdateRequest>) => Promise<z.infer<typeof S.ChatsUpdateResponse>>;
    delete: (req: In<typeof S.ChatsDeleteRequest>) => Promise<z.infer<typeof S.ChatsDeleteResponse>>;
    send: (req: In<typeof S.ChatsSendRequest>) => Promise<z.infer<typeof S.ChatsSendResponse>>;
    cancel: (req: In<typeof S.ChatsCancelRequest>) => Promise<z.infer<typeof S.ChatsCancelResponse>>;
    changeDiffs: (
      req: In<typeof S.ChatsChangeDiffsRequest>,
    ) => Promise<z.infer<typeof S.ChatsChangeDiffsResponse>>;
    resolveChanges: (
      req: In<typeof S.ChatsResolveChangesRequest>,
    ) => Promise<z.infer<typeof S.ChatsResolveChangesResponse>>;
    /** Skills for the composer's `/` picker. */
    skills: (req: In<typeof S.ChatsSkillsRequest>) => Promise<z.infer<typeof S.ChatsSkillsResponse>>;
    /** Files for the composer's `@` picker. */
    files: (req: In<typeof S.ChatsFilesRequest>) => Promise<z.infer<typeof S.ChatsFilesResponse>>;
    onEvent: (handler: (event: z.infer<typeof S.ChatsEventPayload>) => void) => Unsubscribe;
  };

  /**
   * Filesystem browsing (Phase 16) plus writes (Phase 24). The four write
   * methods are repo scope only — `claude-home` is not expressible in their
   * request types — and every one resolves to a `GitOpResult`, never rejects.
   */
  fs: {
    listDir: (req: In<typeof S.FsListDirRequest>) => Promise<z.infer<typeof S.FsListDirResponse>>;
    readFile: (
      req: In<typeof S.FsReadFileRequest>,
    ) => Promise<z.infer<typeof S.FsReadFileResponse>>;
    /** Overwrite an existing file. Refuses (`code: 'stale-write'`) on a moved `FsVersion`. */
    writeFile: (req: In<typeof S.FsWriteFileRequest>) => Promise<GitOpResult>;
    create: (req: In<typeof S.FsCreateRequest>) => Promise<GitOpResult>;
    rename: (req: In<typeof S.FsRenameRequest>) => Promise<GitOpResult>;
    /** Through the OS Trash, not `unlink` — recoverable in the Finder. */
    delete: (req: In<typeof S.FsDeleteRequest>) => Promise<GitOpResult>;
    /** File count + total bytes for a directory, capped — see `FS_DIR_STATS_WALK_CAP`. */
    dirStats: (
      req: In<typeof S.FsDirStatsRequest>,
    ) => Promise<z.infer<typeof S.FsDirStatsResponse>>;
    /** `git grep` over the tracked working tree — see `FS_SEARCH_MAX_MATCHES`. */
    search: (req: In<typeof S.FsSearchRequest>) => Promise<z.infer<typeof S.FsSearchResponse>>;
    /** List tracked and untracked files via `git ls-files` (capped at 20 000) — Phase 23 Theme G. */
    listFiles: (
      req: In<typeof S.FsListFilesRequest>,
    ) => Promise<z.infer<typeof S.FsListFilesResponse>>;
  };

  /**
   * The machine's live vitals, for the footer's right cluster.
   *
   * `start`/`stop` are one-way sends with nothing to report back, and `start`
   * doubles as the cadence control: re-sending it with a different
   * `intervalMs` re-arms the existing sampler rather than adding a second one.
   * That keeps cadence a consequence of what is on screen (the flyout opening
   * escalates to 2s) instead of a separate verb the two sides must agree on.
   *
   * A sample OMITS any metric this machine cannot report. Nothing here is ever
   * zero-filled — see MetricSample.
   */
  metrics: {
    start: (req: In<typeof S.MetricsStartRequest>) => void;
    stop: () => void;
    onSample: (handler: (sample: MetricSample) => void) => Unsubscribe;
  };

  /**
   * The selected repository's own opinion of itself, from its own linter.
   *
   * The only surface in this app that executes a binary belonging to the
   * repository rather than to us, which is why it is the only one with a
   * trust verb. `run` does nothing at all until `trust` has recorded a grant
   * for the exact command it is about to spawn; an untrusted repo resolves to
   * `{ok:false, reason:'untrusted'}` rather than prompting from main, because
   * the prompt is a renderer concern and main must not be able to block on one.
   *
   * `detect` is safe to call unprompted — it reads the filesystem and executes
   * nothing. `run` never is.
   *
   * Nothing here rejects: every failure is a reason code the footer renders.
   */
  diag: {
    trustStatus: (
      req: In<typeof S.DiagTrustStatusRequest>,
    ) => Promise<z.infer<typeof S.DiagTrustStatusResponse>>;
    /** Approve the exact command the user was shown. */
    trust: (req: In<typeof S.DiagTrustRequest>) => Promise<z.infer<typeof S.DiagTrustResponse>>;
    /** Revoke the grant. The configured command is kept, so re-enabling is one click. */
    untrust: (
      req: In<typeof S.DiagUntrustRequest>,
    ) => Promise<z.infer<typeof S.DiagUntrustResponse>>;
    /** What could be run here. Ranked; empty for a repo with no recognised tooling. */
    detect: (req: In<typeof S.DiagDetectRequest>) => Promise<z.infer<typeof S.DiagDetectResponse>>;
    /** Spawn and parse. Manual only — nothing in the app calls this on a file change. */
    run: (req: In<typeof S.DiagRunRequest>) => Promise<z.infer<typeof S.DiagRunResponse>>;
  };

  /**
   * Workflows (Phase 43) — global, not per-repo, and unrelated to
   * `forge.workflows` above, which means *GitHub Actions*. See `workflow.ts`.
   *
   * `run` resolves with the freshly-minted run rather than the finished one: a
   * run can take minutes, and its progress arrives on `onRunChanged`.
   *
   * **That event now carries the run itself** (Phase 95 Theme I), not
   * nothing — the one thing every `emitChanged` call site in
   * `workflow-engine.ts` always has fresh in hand. Theme G's history view
   * still just re-fetches by id on any ping (its `useWorkflowRunEvents`
   * predates this and needs no ordering guarantee); the editing canvas is
   * the new consumer that reads the payload directly, so a run in flight
   * lights up node by node without a second round trip per settle.
   */
  workflow: {
    list: () => Promise<z.infer<typeof S.WorkflowListResponse>>;
    /** Upsert. A create is a save of an id the store has not seen before. */
    save: (
      req: In<typeof S.WorkflowSaveRequest>,
    ) => Promise<z.infer<typeof S.WorkflowSaveResponse>>;
    /** Refused while one of this workflow's runs is still in flight. */
    delete: (req: In<typeof S.WorkflowDeleteRequest>) => Promise<GitOpResult>;
    run: (req: In<typeof S.WorkflowRunRequest>) => Promise<z.infer<typeof S.WorkflowRunResponse>>;
    cancel: (req: In<typeof S.WorkflowCancelRequest>) => Promise<GitOpResult>;
    /** Phase 97 Theme G — the run panel's Resume action on an `interrupted` run. */
    resume: (req: In<typeof S.WorkflowResumeRequest>) => Promise<z.infer<typeof S.WorkflowResumeResponse>>;
    /** Phase 97 Theme D — decide a `gate` node currently `waiting`, from the run panel. */
    gateDecide: (req: In<typeof S.WorkflowGateDecideRequest>) => Promise<GitOpResult>;
    /** Phase 97 Theme L — user-saved templates for the gallery's own section. */
    templates: {
      list: () => Promise<z.infer<typeof S.WorkflowTemplatesListResponse>>;
      save: (
        req: In<typeof S.WorkflowTemplateSaveRequest>,
      ) => Promise<z.infer<typeof S.WorkflowTemplateSaveResponse>>;
      delete: (req: In<typeof S.WorkflowTemplateDeleteRequest>) => Promise<GitOpResult>;
    };
    runs: {
      list: (
        req: In<typeof S.WorkflowRunsListRequest>,
      ) => Promise<z.infer<typeof S.WorkflowRunsListResponse>>;
      get: (
        req: In<typeof S.WorkflowRunsGetRequest>,
      ) => Promise<z.infer<typeof S.WorkflowRunsGetResponse>>;
    };
    onRunChanged: (handler: (event: z.infer<typeof S.WorkflowRunChangedEventSchema>) => void) => Unsubscribe;
    /**
     * An `agent`/`script` node (Phase 95 Theme J) started a real terminal
     * session — see the channel's own doc in `channels.ts`.
     */
    onNodeSessionStarted: (
      handler: (event: z.infer<typeof S.WorkflowNodeSessionStartedEvent>) => void,
    ) => Unsubscribe;
    /** One-way, like `update.setChannel` — sent on change, not synced on boot. */
    setDefaults: (req: In<typeof S.WorkflowSetDefaultsRequest>) => void;
  };

  /**
   * The workflow demo API (Phase 43 Theme D) — a real `node:http` CRUD server
   * in main, bound to `127.0.0.1` on an ephemeral port, so an HTTP workflow is
   * immediately, honestly testable on a machine with no network.
   *
   * Off by default and started explicitly: a server that starts itself because
   * you opened a view is a surprise, and on macOS it can raise a firewall
   * prompt the user did not ask for. `status` is the only source of the port.
   */
  demoApi: {
    start: () => Promise<z.infer<typeof S.DemoApiStartResponse>>;
    stop: () => Promise<GitOpResult>;
    status: () => Promise<z.infer<typeof S.DemoApiStatusResponse>>;
  };

  /**
   * Enum-keyed secrets in main's `safeStorage` vault (Phase 76 Theme D). Values
   * never cross back on read — the finance proxy reads the Twelve Data key
   * internally.
   */
  secrets: {
    get: (req: In<typeof S.SecretsGetRequest>) => Promise<z.infer<typeof S.SecretsGetResponse>>;
    set: (req: In<typeof S.SecretsSetRequest>) => Promise<void>;
    /** Whether a key is set, without the value (Phase 96 Theme F) — use this for `ollama.apiKey`. */
    has: (req: In<typeof S.SecretsHasRequest>) => Promise<z.infer<typeof S.SecretsHasResponse>>;
  };

  /** Per-app vault grants (Phase 113 Theme J slice 2) — names only, never a stored value. */
  vaultGrants: {
    list: (req: In<typeof S.VaultGrantsListRequest>) => Promise<z.infer<typeof S.VaultGrantsListResponse>>;
    set: (req: In<typeof S.VaultGrantSetRequest>) => Promise<z.infer<typeof S.VaultGrantSetResponse>>;
    revoke: (req: In<typeof S.VaultGrantRevokeRequest>) => Promise<z.infer<typeof S.VaultGrantRevokeResponse>>;
  };

  /** Guest pairing with the vault host (Phase 113): who paired, conflicts, and Unpair. Never a key. */
  vaultPairings?: {
    list: (req: In<typeof S.VaultPairingsListRequest>) => Promise<z.infer<typeof S.VaultPairingsListResponse>>;
    unpair: (req: In<typeof S.VaultPairingUnpairRequest>) => Promise<z.infer<typeof S.VaultPairingUnpairResponse>>;
  };

  /** Vault lock state & unlock (Phase 118 Theme B). */
  vaultLock?: {
    status: (req: In<typeof S.VaultLockStatusRequest>) => Promise<z.infer<typeof S.VaultLockStatusResponse>>;
    lock: (req: In<typeof S.VaultLockRequest>) => Promise<z.infer<typeof S.VaultLockResponse>>;
    unlock: (req: In<typeof S.VaultUnlockRequest>) => Promise<z.infer<typeof S.VaultUnlockResponse>>;
  };

  /** Vault tamper-evident audit log (Phase 118 Theme D). */
  vaultAudit?: {
    list: (req: In<typeof S.VaultAuditListRequest>) => Promise<z.infer<typeof S.VaultAuditListResponse>>;
    verify: (req: In<typeof S.VaultAuditVerifyRequest>) => Promise<z.infer<typeof S.VaultAuditVerifyResponse>>;
    export: (req: In<typeof S.VaultAuditExportRequest>) => Promise<z.infer<typeof S.VaultAuditExportResponse>>;
  };

  /** Vault breach checker (Phase 118 Theme E). */
  vaultBreach?: {
    check: (req: In<typeof S.VaultBreachCheckRequest>) => Promise<z.infer<typeof S.VaultBreachCheckResponse>>;
  };

  /** One-shot re-authenticated reveal and copy without leaving a trace (Phase 118 Theme C). */
  vaultSecrets?: {
    revealOnce: (req: In<typeof S.VaultRevealOnceRequest>) => Promise<z.infer<typeof S.VaultRevealOnceResponse>>;
    copyOnce: (req: In<typeof S.VaultCopyOnceRequest>) => Promise<z.infer<typeof S.VaultCopyOnceResponse>>;
  };

  /** Secret scanning & pre-commit hook management (Phase 118 Theme F). */
  vaultScan?: {
    history: (req: In<typeof S.VaultScanHistoryRequest>) => Promise<z.infer<typeof S.VaultScanHistoryResponse>>;
    hookStatus: (req: In<typeof S.VaultHookStatusRequest>) => Promise<z.infer<typeof S.VaultHookStatusResponse>>;
    hookInstall: (req: In<typeof S.VaultHookInstallRequest>) => Promise<z.infer<typeof S.VaultHookInstallResponse>>;
    hookUninstall: (req: In<typeof S.VaultHookUninstallRequest>) => Promise<z.infer<typeof S.VaultHookUninstallResponse>>;
  };

  /** Encrypted export and import (Phase 118 Theme G). */
  vaultBackup?: {
    export: (req: In<typeof S.VaultExportRequest>) => Promise<z.infer<typeof S.VaultExportResponse>>;
    importPreview: (req: In<typeof S.VaultImportPreviewRequest>) => Promise<z.infer<typeof S.VaultImportPreviewResponse>>;
    import: (req: In<typeof S.VaultImportRequest>) => Promise<z.infer<typeof S.VaultImportResponse>>;
    pickExportPath: (req?: In<typeof S.VaultPickExportPathRequest>) => Promise<z.infer<typeof S.VaultPickExportPathResponse>>;
    pickImportPath: (req?: In<typeof S.VaultPickImportPathRequest>) => Promise<z.infer<typeof S.VaultPickImportPathResponse>>;
  };

  /**
   * Finance provider fetches proxied through main (Phase 76 Theme D) so API
   * keys and CoinGecko/Twelve Data hosts stay out of the renderer.
   */
  finance: {
    search: (req: In<typeof S.FinanceSearchRequest>) => Promise<z.infer<typeof S.FinanceSearchResponse>>;
    quote: (req: In<typeof S.FinanceQuoteRequest>) => Promise<z.infer<typeof S.FinanceQuoteResponse>>;
    history: (req: In<typeof S.FinanceHistoryRequest>) => Promise<z.infer<typeof S.FinanceHistoryResponse>>;
  };

  /**
   * Read-only brokerage and exchange accounts (Phase 113 Theme P slice 2). Credentials go in through
   * `add`/`test` once and never come back: no method here returns one, and none places an order.
   */
  financeAccounts: {
    list: () => Promise<z.infer<typeof S.FinanceAccountsListResponse>>;
    test: (req: In<typeof S.FinanceAccountTestRequest>) => Promise<z.infer<typeof S.FinanceAccountTestResponse>>;
    add: (req: In<typeof S.FinanceAccountAddRequest>) => Promise<z.infer<typeof S.FinanceAccountAddResponse>>;
    remove: (req: In<typeof S.FinanceAccountRemoveRequest>) => Promise<z.infer<typeof S.FinanceAccountRemoveResponse>>;
    snapshots: (
      req: In<typeof S.FinanceAccountSnapshotsRequest>,
    ) => Promise<z.infer<typeof S.FinanceAccountSnapshotsResponse>>;
  };

  /**
   * The Finance dashboard's data (key-free, fetched in main, USD-denominated)
   * and its simulated portfolio. Every op resolves with a `GitOpResult` — a
   * rate-limited provider or a refused withdrawal is an outcome, not a throw.
   */
  markets: {
    series: (req: In<typeof S.MarketsSeriesRequest>) => Promise<z.infer<typeof S.MarketsSeriesResponse>>;
    quotes: (req: In<typeof S.MarketsQuotesRequest>) => Promise<z.infer<typeof S.MarketsQuotesResponse>>;
    search: (req: In<typeof S.MarketsSearchRequest>) => Promise<z.infer<typeof S.MarketsSearchResponse>>;
    rates: () => Promise<z.infer<typeof S.MarketsRatesResponse>>;
    portfolio: () => Promise<z.infer<typeof S.MarketsPortfolioResponse>>;
    apply: (req: In<typeof S.MarketsPortfolioOpRequest>) => Promise<z.infer<typeof S.MarketsPortfolioResponse>>;
    news: (req: In<typeof S.MarketsNewsRequest>) => Promise<z.infer<typeof S.MarketsNewsResponse>>;
  };

  /**
   * Video Studio (Phase 44) — global, not per-repo, and this app ships no
   * Remotion dependency anywhere; see `video.ts`. Projects are discovered
   * from disk, not registered, so there is no `save` — only `create` (copy
   * the template) and `remove`. `studio.start`/`render.start` resolve with
   * the freshly-minted status/render; live progress arrives on
   * `onStudioChanged`/`onRenderProgress`.
   */
  video: {
    project: {
      list: () => Promise<z.infer<typeof S.VideoProjectListResponse>>;
      get: (
        req: In<typeof S.VideoProjectGetRequest>,
      ) => Promise<z.infer<typeof S.VideoProjectGetResponse>>;
      create: (
        req: In<typeof S.VideoProjectCreateRequest>,
      ) => Promise<z.infer<typeof S.VideoProjectCreateResponse>>;
      remove: (req: In<typeof S.VideoProjectRemoveRequest>) => Promise<GitOpResult>;
    };
    studio: {
      start: (
        req: In<typeof S.VideoStudioStartRequest>,
      ) => Promise<z.infer<typeof S.VideoStudioStartResponse>>;
      stop: (req: In<typeof S.VideoStudioStopRequest>) => Promise<GitOpResult>;
      status: (
        req: In<typeof S.VideoStudioStatusRequest>,
      ) => Promise<z.infer<typeof S.VideoStudioStatusResponse>>;
    };
    render: {
      start: (
        req: In<typeof S.VideoRenderStartRequest>,
      ) => Promise<z.infer<typeof S.VideoRenderStartResponse>>;
      cancel: (req: In<typeof S.VideoRenderCancelRequest>) => Promise<GitOpResult>;
      list: (
        req: In<typeof S.VideoRenderListRequest>,
      ) => Promise<z.infer<typeof S.VideoRenderListResponse>>;
    };
    toolchain: (
      req: In<typeof S.VideoToolchainRequest>,
    ) => Promise<z.infer<typeof S.VideoToolchainResponse>>;
    /** A shallow, read-only listing of `assets/`, one project's `input/`, or its `output/`. */
    files: (
      req: In<typeof S.VideoProjectFilesRequest>,
    ) => Promise<z.infer<typeof S.VideoProjectFilesResponse>>;
    /** One text file's content, read-only — `BRIEF.md`/`EDITORIAL_SCRIPT.md` (Theme F). */
    readFile: (
      req: In<typeof S.VideoProjectReadFileRequest>,
    ) => Promise<z.infer<typeof S.VideoProjectReadFileResponse>>;
    /** Reveal a listed file in the OS file manager (Theme E). */
    revealFile: (
      req: In<typeof S.VideoFileHandoffRequest>,
    ) => Promise<z.infer<typeof S.VideoFileHandoffResponse>>;
    /** Open a listed file in its OS default app (Theme E). */
    openFile: (
      req: In<typeof S.VideoFileHandoffRequest>,
    ) => Promise<z.infer<typeof S.VideoFileHandoffResponse>>;
    /** The Settings page's own read/write of the one setting Video Studio has. */
    root: {
      get: () => Promise<z.infer<typeof S.VideoRootGetResponse>>;
      set: (
        req: In<typeof S.VideoRootSetRequest>,
      ) => Promise<z.infer<typeof S.VideoRootSetResponse>>;
      /** Phase 99 Theme D — in-repo layout → `.midnite/media/video` → global; adopted by every video op. */
      resolve: (
        req: In<typeof S.VideoRootResolveRequest>,
      ) => Promise<z.infer<typeof S.VideoRootResolveResponse>>;
    };
    /** Phase 99 Theme D — Setup Video scaffold into `<repo>/.midnite/media/video/`. */
    setup: (req: In<typeof S.VideoSetupRequest>) => Promise<z.infer<typeof S.VideoSetupResponse>>;
    /** Phase 99 Theme H — the video root's engine (Remotion | HyperFrames): read it, or switch it. */
    engine: {
      get: (req: In<typeof S.VideoEngineGetRequest>) => Promise<z.infer<typeof S.VideoEngineGetResponse>>;
      set: (req: In<typeof S.VideoEngineSetRequest>) => Promise<z.infer<typeof S.VideoEngineSetResponse>>;
    };
    onStudioChanged: (
      handler: (event: z.infer<typeof S.VideoStudioChangedPayload>) => void,
    ) => Unsubscribe;
    onRenderProgress: (
      handler: (event: z.infer<typeof S.VideoRenderProgressPayload>) => void,
    ) => Unsubscribe;
  };

  /**
   * Media ▸ Games (Phase 107 Themes A + B) — game repos, the games location
   * setting and the sandboxed runner. Global, not per-repo: a game is its own
   * git repo. Ops answer `GitOpResult` envelopes; runner state and console
   * output arrive on the `on*` subscriptions.
   */
  games: {
    settings: {
      get: () => Promise<z.infer<typeof S.GamesSettingsGetResponse>>;
      set: (req: In<typeof S.GamesSettingsSetRequest>) => Promise<z.infer<typeof S.GamesSettingsSetResponse>>;
    };
    list: () => Promise<z.infer<typeof S.GamesListResponse>>;
    create: (req: In<typeof S.GamesCreateRequest>) => Promise<z.infer<typeof S.GamesCreateResponse>>;
    add: (req: In<typeof S.GamesAddRequest>) => Promise<z.infer<typeof S.GamesAddResponse>>;
    /** Game management (Phase 149 Theme I). Delete moves the folder to the Trash, never `rm`. */
    rename: (req: In<typeof S.GamesRenameRequest>) => Promise<GitOpResult>;
    forget: (req: In<typeof S.GamesForgetRequest>) => Promise<GitOpResult>;
    reveal: (req: In<typeof S.GamesRevealRequest>) => Promise<GitOpResult>;
    deleteInfo: (req: In<typeof S.GamesDeleteInfoRequest>) => Promise<z.infer<typeof S.GamesDeleteInfoResponse>>;
    delete: (req: In<typeof S.GamesDeleteRequest>) => Promise<GitOpResult>;
    manifest: {
      get: (req: In<typeof S.GamesGetManifestRequest>) => Promise<z.infer<typeof S.GamesGetManifestResponse>>;
      set: (req: In<typeof S.GamesSetManifestRequest>) => Promise<GitOpResult>;
    };
    run: (req: In<typeof S.GamesRunRequest>) => Promise<z.infer<typeof S.GamesRunResponse>>;
    stop: (req: In<typeof S.GamesStopRequest>) => Promise<GitOpResult>;
    reload: (req: In<typeof S.GamesReloadRequest>) => Promise<GitOpResult>;
    /** One-way: the centre column's measured rect, in CSS pixels. */
    setBounds: (req: In<typeof S.GamesSetBoundsRequest>) => void;
    /** One-way: hide / show the runner's native view. */
    setVisible: (req: In<typeof S.GamesSetVisibleRequest>) => void;
    toolbar: (req: In<typeof S.GamesToolbarRequest>) => Promise<GitOpResult>;
    /** Read or change the running game's juice settings through its `window.__midnite.juice` hook. */
    juice: (req: In<typeof S.GamesJuiceRequest>) => Promise<z.infer<typeof S.GamesJuiceResponse>>;
    logs: (req: In<typeof S.GamesLogsRequest>) => Promise<z.infer<typeof S.GamesLogsResponse>>;
    kitUpgrade: (req: In<typeof S.GamesKitUpgradeRequest>) => Promise<z.infer<typeof S.GamesKitUpgradeResponse>>;
    /** Phase 149 Theme C: the game doctor — every finding against the Midnite game standard. Read-only. */
    doctor: (req: In<typeof S.GamesDoctorRequest>) => Promise<z.infer<typeof S.GamesDoctorResponse>>;
    /** Phase 149 Theme D: apply one safe fix (one commit on `midnite-game.json`), answering the fresh diagnosis. */
    doctorFix: (req: In<typeof S.GamesDoctorFixRequest>) => Promise<z.infer<typeof S.GamesDoctorFixResponse>>;
    /**
     * Levels (Phase 132 Theme C): `levels/<scene>.tmj`. `set` writes one file and makes one commit naming only
     * it; `goto` restarts a running game at a scene, or sets where the next run starts.
     */
    levels: {
      list: (req: In<typeof S.GamesLevelsRequest>) => Promise<z.infer<typeof S.GamesLevelsResponse>>;
      get: (req: In<typeof S.GamesLevelGetRequest>) => Promise<z.infer<typeof S.GamesLevelGetResponse>>;
      set: (req: In<typeof S.GamesLevelSetRequest>) => Promise<z.infer<typeof S.GamesLevelSetResponse>>;
      /** Phase 145 Theme B: a level's commit history, and its content at one commit. */
      history: (req: In<typeof S.GamesLevelHistoryRequest>) => Promise<z.infer<typeof S.GamesLevelHistoryResponse>>;
      /** Phase 145 Theme D: a scene's comment pins (`levels/<scene>.notes.json`), read and written as one commit. */
      notes: (req: In<typeof S.GamesLevelNotesGetRequest>) => Promise<z.infer<typeof S.GamesLevelNotesGetResponse>>;
      setNotes: (req: In<typeof S.GamesLevelNotesSetRequest>) => Promise<z.infer<typeof S.GamesLevelNotesSetResponse>>;
      at: (req: In<typeof S.GamesLevelAtRequest>) => Promise<z.infer<typeof S.GamesLevelAtResponse>>;
      mapAsset: (req: In<typeof S.GamesLevelMapAssetRequest>) => Promise<z.infer<typeof S.GamesLevelMapAssetResponse>>;
      /** A `model` asset's bytes for the 3D view (Phase 136 Theme F). */
      model: (req: In<typeof S.GamesLevelModelRequest>) => Promise<z.infer<typeof S.GamesLevelModelResponse>>;
      /** Phase 139 Theme F: `levels/prefabs/<name>.prefab.json`; `set` and `delete` each make one commit naming only that file. */
      prefabs: {
        list: (req: In<typeof S.GamesLevelPrefabsRequest>) => Promise<z.infer<typeof S.GamesLevelPrefabsResponse>>;
        get: (req: In<typeof S.GamesLevelPrefabGetRequest>) => Promise<z.infer<typeof S.GamesLevelPrefabGetResponse>>;
        set: (req: In<typeof S.GamesLevelPrefabSetRequest>) => Promise<z.infer<typeof S.GamesLevelPrefabSetResponse>>;
        delete: (req: In<typeof S.GamesLevelPrefabDeleteRequest>) => Promise<z.infer<typeof S.GamesLevelPrefabDeleteResponse>>;
      };
      /** An image-like asset's thumbnail source as a data URL (Phase 139 Theme A). */
      assetThumb: (req: In<typeof S.GamesLevelAssetThumbRequest>) => Promise<z.infer<typeof S.GamesLevelAssetThumbResponse>>;
      /** The roads, buildings, sharper drape and fine heights of the terrain under an area, for a level too large for one detail. */
      terrainDetail: (req: In<typeof S.GamesLevelTerrainDetailRequest>) => Promise<z.infer<typeof S.GamesLevelTerrainDetailResponse>>;
      /** Phase 140 Theme B: run the editor's unsaved level without a commit; `previewEnd` drops the in-memory overlay. */
      preview: (req: In<typeof S.GamesLevelPreviewRequest>) => Promise<z.infer<typeof S.GamesLevelPreviewResponse>>;
      previewEnd: (req: In<typeof S.GamesLevelPreviewEndRequest>) => Promise<GitOpResult>;
      /** Phase 138 Theme C: main asks the open level editor something (snapshot, apply, select, frame, view). */
      onEditorRequest: (handler: (event: z.infer<typeof S.GamesLevelEditorRequestPayload>) => void) => Unsubscribe;
      /** One-way answer to an `onEditorRequest`. */
      editorReply: (payload: z.input<typeof S.GamesLevelEditorReply>) => void;
      /** One-way presence: the scene the editor shows (`null` once it closes). */
      editorOpen: (scene: z.input<typeof S.GamesLevelEditorOpenPayload>) => void;
    };
    goto: (req: In<typeof S.GamesGotoRequest>) => Promise<z.infer<typeof S.GamesGotoResponse>>;
    /**
     * Live entities (Phase 140 Theme D): `get` reads a running game's `window.__midnite.entities()` once; `watch`
     * subscribes this window to the 4 Hz `onEntityState` feed and returns its unsubscribe. The feed pauses with
     * the game and stops with it; hidden windows should unsubscribe.
     */
    entities: {
      get: (req: In<typeof S.GamesEntitiesRequest>) => Promise<z.infer<typeof S.GamesEntitiesResponse>>;
      watch: (req: In<typeof S.GamesEntitiesRequest>) => Unsubscribe;
    };
    onEntityState: (handler: (event: z.infer<typeof S.GamesEntityStatePayload>) => void) => Unsubscribe;
    /** Phase 140 Theme G: switch the running game's debug overlays (`window.__midnite.debug`); switches left out keep their setting. */
    debug: (req: In<typeof S.GamesDebugRequest>) => Promise<z.infer<typeof S.GamesDebugResponse>>;
    /** The running game's nav-mesh (`window.__midnite.navMesh()`), for the editor's Nav-mesh overlay. */
    navMesh: (req: In<typeof S.GamesNavMeshRequest>) => Promise<z.infer<typeof S.GamesNavMeshResponse>>;
    /** Move a game's runner into the `game` popout window; closing that window docks it back. */
    popOut: (req: In<typeof S.GamesPopOutRequest>) => Promise<GitOpResult>;
    /** Which game the `game` popout hosts — how the popout's own renderer learns what to show. */
    popped: () => Promise<z.infer<typeof S.GamesPoppedResponse>>;
    onPopState: (handler: (event: z.infer<typeof S.GamesPopStatePayload>) => void) => Unsubscribe;
    onChanged: (handler: (event: z.infer<typeof S.GamesChangedPayload>) => void) => Unsubscribe;
    /** An agent's `game_open` asked the window to show a game. */
    onOpen: (handler: (event: z.infer<typeof S.GamesOpenPayload>) => void) => Unsubscribe;
    onRunState: (handler: (event: z.infer<typeof S.GamesRunStatePayload>) => void) => Unsubscribe;
    onConsole: (handler: (event: z.infer<typeof S.GamesConsolePayload>) => void) => Unsubscribe;
    /**
     * Create and iterate (Theme M): an agent CLI (file tools + this game's `game_*` tools, no
     * shell) or an Ollama model edits the repo; every pass that changed files is one commit.
     */
    agent: {
      run: (req: In<typeof S.GamesAgentRunRequest>) => Promise<z.infer<typeof S.GamesAgentRunResponse>>;
      cancel: (req: In<typeof S.GamesAgentCancelRequest>) => Promise<GitOpResult>;
      /** Revert the newest agent commit as a new commit; a conflict is the standard envelope. */
      undo: (req: In<typeof S.GamesAgentUndoRequest>) => Promise<GitOpResult>;
      onProgress: (handler: (event: z.infer<typeof S.GamesAgentProgressPayload>) => void) => Unsubscribe;
    };
    /**
     * The asset bridge (Theme N): copy media into a game's `assets/<kind>/<name>/` with
     * provenance, and re-import it when the source changes. Each import and re-import is its own commit.
     */
    assets: {
      /** The shared asset library: list its collections, read one file for preview. Read-only. */
      library: {
        list: () => Promise<z.infer<typeof S.GamesLibraryListResponse>>;
        read: (req: In<typeof S.GamesLibraryReadRequest>) => Promise<z.infer<typeof S.GamesLibraryReadResponse>>;
        import: (req: In<typeof S.GamesLibraryImportRequest>) => Promise<z.infer<typeof S.GamesImportAssetResponse>>;
      };
      sources: (req: In<typeof S.GamesAssetSourcesRequest>) => Promise<z.infer<typeof S.GamesAssetSourcesResponse>>;
      import: (req: In<typeof S.GamesImportAssetRequest>) => Promise<z.infer<typeof S.GamesImportAssetResponse>>;
      resync: (req: In<typeof S.GamesResyncRequest>) => Promise<z.infer<typeof S.GamesResyncResponse>>;
    };
    /**
     * Play-tests (Theme O): `playtests/*.json` with their last results, and a run of some or
     * all of them in deterministic mode. The same runner `game_playtest` drives over MCP.
     */
    playtests: {
      list: (req: In<typeof S.GamesPlaytestsRequest>) => Promise<z.infer<typeof S.GamesPlaytestsResponse>>;
      run: (req: In<typeof S.GamesPlaytestRunRequest>) => Promise<z.infer<typeof S.GamesPlaytestRunResponse>>;
    };
    /** Web export (Theme P): a folder, a zip or a single HTML file; never overwrites without being told. */
    export: (req: In<typeof S.GamesExportRequest>) => Promise<z.infer<typeof S.GamesExportResponse>>;
  };

  /**
   * Media page (Phase 99 Theme A) — the repo-scoped media store under
   * `<repo>/.midnite/media/<tab>/`, the ffmpeg probe and the export service.
   * Every op answers a `GitOpResult` envelope.
   */
  media: {
    project: {
      list: (
        req: In<typeof S.MediaProjectListRequest>,
      ) => Promise<z.infer<typeof S.MediaProjectListResponse>>;
      create: (
        req: In<typeof S.MediaProjectCreateRequest>,
      ) => Promise<z.infer<typeof S.MediaProjectCreateResponse>>;
      rename: (req: In<typeof S.MediaProjectRenameRequest>) => Promise<GitOpResult>;
      remove: (req: In<typeof S.MediaProjectRemoveRequest>) => Promise<GitOpResult>;
    };
    file: {
      list: (
        req: In<typeof S.MediaFileListRequest>,
      ) => Promise<z.infer<typeof S.MediaFileListResponse>>;
      read: (
        req: In<typeof S.MediaFileReadRequest>,
      ) => Promise<z.infer<typeof S.MediaFileReadResponse>>;
      write: (
        req: In<typeof S.MediaFileWriteRequest>,
      ) => Promise<z.infer<typeof S.MediaFileWriteResponse>>;
      rename: (req: In<typeof S.MediaFileRenameRequest>) => Promise<GitOpResult>;
      remove: (req: In<typeof S.MediaFileRemoveRequest>) => Promise<GitOpResult>;
    };
    /** Images (Theme C): providers + generation, all run in main. */
    image: {
      providers: () => Promise<z.infer<typeof S.MediaImageProvidersResponse>>;
      generate: (
        req: In<typeof S.MediaImageGenerateRequest>,
      ) => Promise<z.infer<typeof S.MediaImageGenerateResponse>>;
      cancel: (req: In<typeof S.MediaImageCancelRequest>) => Promise<GitOpResult>;
      onProgress: (
        handler: (event: z.infer<typeof S.MediaImageProgressPayload>) => void,
      ) => Unsubscribe;
    };
    /**
     * The local media library (Phase 113 Theme R): roots the user picked in a native dialog (main's, so the
     * renderer never names a folder to scan), scans, items and watch progress. Files play from
     * `mstudio-file://library/…`; no channel carries file bytes or a key.
     */
    library: {
      roots: () => Promise<z.infer<typeof S.MediaLibraryRootsResponse>>;
      addRoot: () => Promise<z.infer<typeof S.MediaLibraryAddRootResponse>>;
      removeRoot: (req: In<typeof S.MediaLibraryRemoveRootRequest>) => Promise<GitOpResult>;
      scan: (req: In<typeof S.MediaLibraryScanRequest>) => Promise<z.infer<typeof S.MediaLibraryScanResponse>>;
      items: (req: In<typeof S.MediaLibraryItemsRequest>) => Promise<z.infer<typeof S.MediaLibraryItemsResponse>>;
      progress: (req: In<typeof S.MediaLibraryProgressRequest>) => Promise<GitOpResult>;
      clearProgress: (req: In<typeof S.MediaLibraryClearProgressRequest>) => Promise<GitOpResult>;
      settings: () => Promise<z.infer<typeof S.MediaLibrarySettingsResponse>>;
      setSettings: (req: In<typeof S.MediaLibrarySettingsSetRequest>) => Promise<GitOpResult>;
      onChanged: (handler: (event: z.infer<typeof S.MediaLibraryChangedPayload>) => void) => Unsubscribe;
      onScanProgress: (handler: (event: z.infer<typeof S.MediaLibraryScanProgressPayload>) => void) => Unsubscribe;
      /** Playlists of library items, kept in the library's index (Theme R slice 2). */
      playlists: {
        list: () => Promise<z.infer<typeof S.MediaLibraryPlaylistsResponse>>;
        create: (
          req: In<typeof S.MediaLibraryPlaylistCreateRequest>,
        ) => Promise<z.infer<typeof S.MediaLibraryPlaylistCreateResponse>>;
        rename: (req: In<typeof S.MediaLibraryPlaylistRenameRequest>) => Promise<GitOpResult>;
        setItems: (req: In<typeof S.MediaLibraryPlaylistSetItemsRequest>) => Promise<GitOpResult>;
        delete: (req: In<typeof S.MediaLibraryPlaylistDeleteRequest>) => Promise<GitOpResult>;
      };
      /**
       * Sharing on the local network (Theme R slice 2): a server the user starts, bound to one private address
       * they picked. `status().url` carries the sharing token so the user can hand it out; no key crosses.
       */
      lan: {
        status: () => Promise<z.infer<typeof S.MediaLibraryLanStatusResponse>>;
        start: (req: In<typeof S.MediaLibraryLanStartRequest>) => Promise<z.infer<typeof S.MediaLibraryLanStartResponse>>;
        stop: () => Promise<GitOpResult>;
        regenerateToken: () => Promise<GitOpResult>;
        setSettings: (req: In<typeof S.MediaLibraryLanSettingsSetRequest>) => Promise<GitOpResult>;
        detectFfmpeg: () => Promise<z.infer<typeof S.MediaLibraryLanDetectFfmpegResponse>>;
        chooseFfmpeg: () => Promise<z.infer<typeof S.MediaLibraryLanChooseFfmpegResponse>>;
      };
    };
    /** SFX: Stable Audio Open Small, the opt-in local sound-effect engine. */
    sfx: SfxBridge;
    /** Animations (Phase 125): the global clip library — import, browse, edit. */
    animation: AnimationBridge;
    /** Audio (Theme E): the `AudioProvider` catalogue and Import, all run in main. */
    audio: {
      providers: () => Promise<z.infer<typeof S.MediaAudioProvidersResponse>>;
      import: (
        req: In<typeof S.MediaAudioImportRequest>,
      ) => Promise<z.infer<typeof S.MediaAudioImportResponse>>;
      onProgress: (
        handler: (event: z.infer<typeof S.MediaAudioProgressPayload>) => void,
      ) => Unsubscribe;
      /** Local generation (MusicGen in a utility process); progress arrives on `onProgress`. */
      generate: (
        req: In<typeof S.MediaAudioGenerateRequest>,
      ) => Promise<z.infer<typeof S.MediaAudioGenerateResponse>>;
      cancel: (req: In<typeof S.MediaAudioCancelRequest>) => Promise<GitOpResult>;
      /** Is the local model on disk, and is Ollama up (and with which model)? */
      engine: () => Promise<z.infer<typeof S.MediaAudioEngineResponse>>;
      /** Download + load the local model; progress arrives on `onEngineProgress`. */
      installEngine: () => Promise<GitOpResult>;
      onEngineProgress: (
        handler: (event: z.infer<typeof S.MediaAudioEngineProgressPayload>) => void,
      ) => Unsubscribe;
      /** Ollama prompt expansion — fails soft when the daemon is down. */
      expand: (req: In<typeof S.MediaAudioExpandRequest>) => Promise<z.infer<typeof S.MediaAudioExpandResponse>>;
      /** General MIDI instrument samples (Phase 101 Theme D); cached per program under `userData`. */
      gm: {
        /** Which programs are already on disk. */
        status: () => Promise<z.infer<typeof S.MediaGmStatusResponse>>;
        /** Download one program's samples if missing; progress arrives on `onProgress`. */
        ensure: (req: In<typeof S.MediaGmEnsureRequest>) => Promise<z.infer<typeof S.MediaGmEnsureResponse>>;
        /** Read a cached program's samples (base64 MP3 per note); fails if not downloaded. */
        load: (req: In<typeof S.MediaGmLoadRequest>) => Promise<z.infer<typeof S.MediaGmLoadResponse>>;
        onProgress: (handler: (event: z.infer<typeof S.MediaGmProgressPayload>) => void) => Unsubscribe;
      };
    };
    /**
     * Music editor (Phase 101 Theme B): songs in an Audio project — `<name>.mid` plus the editor's
     * `<name>.song.json`. `import` opens a native picker in main; every call answers a `GitOpResult`.
     */
    music: {
      list: (req: In<typeof S.MediaMusicListRequest>) => Promise<z.infer<typeof S.MediaMusicListResponse>>;
      read: (req: In<typeof S.MediaMusicReadRequest>) => Promise<z.infer<typeof S.MediaMusicReadResponse>>;
      write: (req: In<typeof S.MediaMusicWriteRequest>) => Promise<z.infer<typeof S.MediaMusicWriteResponse>>;
      import: (req: In<typeof S.MediaMusicImportRequest>) => Promise<z.infer<typeof S.MediaMusicImportResponse>>;
      delete: (req: In<typeof S.MediaMusicDeleteRequest>) => Promise<z.infer<typeof S.MediaMusicDeleteResponse>>;
      /** Theme J: save a song as .mid / WAV / MP3 through main's save dialog. */
      export: (req: In<typeof S.MediaMusicExportRequest>) => Promise<z.infer<typeof S.MediaMusicExportResponse>>;
      /** Theme K: land a rendered reference in the project as a Generator variant that links back to the song. */
      sendToGenerator: (req: In<typeof S.MediaMusicSendToGeneratorRequest>) => Promise<z.infer<typeof S.MediaMusicSendToGeneratorResponse>>;
      /** An agent edited a song (engine run or MCP): one event, one undoable step (Theme H). */
      onChanged: (handler: (event: z.infer<typeof S.MediaMusicChangedPayload>) => void) => Unsubscribe;
      /** `music_open` asked for a song to be shown; the Editor tab comes up. */
      onOpen: (handler: (event: z.infer<typeof S.MediaMusicOpenPayload>) => void) => Unsubscribe;
      /** Agent engines: Claude/Codex refine over passes, Ollama and Antigravity write in one pass. */
      agent: {
        run: (req: In<typeof S.MediaMusicAgentRunRequest>) => Promise<z.infer<typeof S.MediaMusicAgentRunResponse>>;
        cancel: (req: In<typeof S.MediaMusicAgentCancelRequest>) => Promise<GitOpResult>;
        onProgress: (handler: (event: z.infer<typeof S.MediaMusicAgentProgressPayload>) => void) => Unsubscribe;
      };
      /** Theme I: the song's chat thread (`<song>.chat.json`): read it, or write the whole thread. */
      chat: {
        read: (req: { repoId: string; project: string; name: string }) => Promise<z.infer<typeof S.MediaMusicChatResponse>>;
        write: (req: { repoId: string; project: string; name: string; chat: SongChat }) => Promise<z.infer<typeof S.MediaMusicChatResponse>>;
      };
      /** Settings ▸ MCP: register Midnite's server in Antigravity's own MCP config (consent required). */
      agy: {
        status: () => Promise<z.infer<typeof S.MediaMusicAgyResponse>>;
        register: (req: { consent: true }) => Promise<z.infer<typeof S.MediaMusicAgyResponse>>;
        unregister: () => Promise<z.infer<typeof S.MediaMusicAgyResponse>>;
      };
    };
    /** Models: LLM-authored 3D (Ollama or an agent CLI), written as .obj/.mtl/.fbx, all in main. */
    model: {
      providers: () => Promise<z.infer<typeof S.MediaModelProvidersResponse>>;
      generate: (
        req: In<typeof S.MediaModelGenerateRequest>,
      ) => Promise<z.infer<typeof S.MediaModelGenerateResponse>>;
      cancel: (req: In<typeof S.MediaModelCancelRequest>) => Promise<GitOpResult>;
      export: (
        req: In<typeof S.MediaModelExportRequest>,
      ) => Promise<z.infer<typeof S.MediaModelExportResponse>>;
      saveEdit: (
        req: In<typeof S.MediaModelSaveEditRequest>,
      ) => Promise<z.infer<typeof S.MediaModelSaveEditResponse>>;
      /** Folder/group operations over `.midnite/media/model/` — every one answers a `GitOpResult`. */
      library: ModelLibraryBridge;
      /** Sculpt mesh binaries and op logs (Phase 104). */
      mesh: ModelMeshBridge;
      /** SF3D, the opt-in local image-to-3D tier. */
      sf3d: Sf3dBridge;
      onProgress: (
        handler: (event: z.infer<typeof S.MediaModelProgressPayload>) => void,
      ) => Unsubscribe;
      /** An agent edited a model — the open editor adopts the new design live. */
      onChanged: (
        handler: (event: z.infer<typeof S.MediaModelChangedPayload>) => void,
      ) => Unsubscribe;
      /** `model_open` asked for a model to be shown. */
      onOpen: (handler: (event: z.infer<typeof S.MediaModelOpenPayload>) => void) => Unsubscribe;
    };
    /** Terrain (Phase 105): a heightfield from up to three optional images, built in a utility process. */
    terrain: {
      library: (req: In<typeof S.MediaTerrainLibraryRequest>) => Promise<z.infer<typeof S.MediaTerrainLibraryResponse>>;
      get: (req: In<typeof S.MediaTerrainGetRequest>) => Promise<z.infer<typeof S.MediaTerrainGetResponse>>;
      setSpec: (req: In<typeof S.MediaTerrainSetSpecRequest>) => Promise<z.infer<typeof S.MediaTerrainSetSpecResponse>>;
      /** Attach (as bytes — the renderer never names a path) or remove one of the three images. */
      setInput: (req: In<typeof S.MediaTerrainSetInputRequest>) => Promise<z.infer<typeof S.MediaTerrainSetInputResponse>>;
      /** Resolves when the build ends; progress arrives on `onProgress`. */
      build: (req: In<typeof S.MediaTerrainBuildRequest>) => Promise<z.infer<typeof S.MediaTerrainBuildResponse>>;
      cancel: (req: In<typeof S.MediaTerrainCancelRequest>) => Promise<GitOpResult>;
      paint: (req: In<typeof S.MediaTerrainPaintRequest>) => Promise<GitOpResult>;
      /** Theme H: a live roads-mask preview (and eyedropper) without a build. */
      roadKey: (req: In<typeof S.MediaTerrainRoadKeyRequest>) => Promise<z.infer<typeof S.MediaTerrainRoadKeyResponse>>;
      export: (req: In<typeof S.MediaTerrainExportRequest>) => Promise<z.infer<typeof S.MediaTerrainExportResponse>>;
      onProgress: (handler: (event: z.infer<typeof S.MediaTerrainProgressPayload>) => void) => Unsubscribe;
      onChanged: (handler: (event: z.infer<typeof S.MediaTerrainChangedPayload>) => void) => Unsubscribe;
      /** `terrain_open` asked for a terrain to be shown. */
      onOpen: (handler: (event: z.infer<typeof S.MediaTerrainOpenPayload>) => void) => Unsubscribe;
    };
    /** Sprites (Phase 106): precise 2D assets, generated as cancellable jobs. */
    sprite: {
      library: (req: In<typeof S.MediaSpriteLibraryRequest>) => Promise<z.infer<typeof S.MediaSpriteLibraryResponse>>;
      get: (req: In<typeof S.MediaSpriteGetRequest>) => Promise<z.infer<typeof S.MediaSpriteGetResponse>>;
      setSpec: (req: In<typeof S.MediaSpriteSetSpecRequest>) => Promise<z.infer<typeof S.MediaSpriteSetSpecResponse>>;
      /** Attach a reference image (as bytes), point at a Models asset, or remove it. */
      setReference: (req: In<typeof S.MediaSpriteSetReferenceRequest>) => Promise<GitOpResult>;
      /** Starts a job and resolves with its id at once; progress arrives on `onProgress`. */
      generate: (req: In<typeof S.MediaSpriteGenerateRequest>) => Promise<z.infer<typeof S.MediaSpriteGenerateResponse>>;
      cancel: (req: In<typeof S.MediaSpriteCancelRequest>) => Promise<GitOpResult>;
      /** Frame-strip edits (Theme G); `jobId` comes back when the patch re-rolled frames. */
      patchFrames: (req: In<typeof S.MediaSpritePatchFramesRequest>) => Promise<z.infer<typeof S.MediaSpritePatchFramesResponse>>;
      /** Packs the atlas into the asset's `export/`, and into `<dest>/<name>.sprite/` when `dest` is set. */
      export: (req: In<typeof S.MediaSpriteExportRequest>) => Promise<z.infer<typeof S.MediaSpriteExportResponse>>;
      /** Imports a Tiled `.tmj` as a new map asset; with no `path`, main asks with a file dialog (cancel answers `{}`). */
      importMap: (req: In<typeof S.MediaSpriteImportMapRequest>) => Promise<z.infer<typeof S.MediaSpriteImportMapResponse>>;
      onProgress: (handler: (event: z.infer<typeof S.MediaSpriteProgressPayload>) => void) => Unsubscribe;
      onChanged: (handler: (event: z.infer<typeof S.MediaSpriteChangedPayload>) => void) => Unsubscribe;
      /** `sprite_open` asked for an asset to be shown. */
      onOpen: (handler: (event: z.infer<typeof S.MediaSpriteOpenPayload>) => void) => Unsubscribe;
      /** Rendered from 3D (Theme E): main asks this window to render a Models character. */
      onRenderRequest: (handler: (event: z.infer<typeof S.MediaSpriteRenderRequestPayload>) => void) => Unsubscribe;
      /** Acknowledges a render request; main fails the job if no window does within 10 s. */
      renderReady: (req: In<typeof S.MediaSpriteRenderReadyRequest>) => Promise<GitOpResult>;
      /** Posts one batch of rendered frames; a failed answer means the job is gone (cancelled) — stop rendering. */
      renderFrames: (req: In<typeof S.MediaSpriteRenderFramesRequest>) => Promise<GitOpResult>;
    };
    /** Maps (Phase 108): the project file and the tile sources (every tile itself is fetched on `mstudio-tile:`). */
    map: {
      get: (req: In<typeof S.MediaMapGetRequest>) => Promise<z.infer<typeof S.MediaMapGetResponse>>;
      setView: (req: In<typeof S.MediaMapSetViewRequest>) => Promise<z.infer<typeof S.MediaMapSetViewResponse>>;
      sources: () => Promise<z.infer<typeof S.MediaMapSourcesResponse>>;
      cache: (req: In<typeof S.MediaMapCacheRequest>) => Promise<z.infer<typeof S.MediaMapCacheResponse>>;
      /** Theme D: capture a square of the real world as a heightmap (16-bit PNG, `.r32`, GeoTIFF). */
      capture: (req: In<typeof S.MediaMapCaptureRequest>) => Promise<z.infer<typeof S.MediaMapCaptureResponse>>;
      captureCancel: (req: In<typeof S.MediaMapCaptureCancelRequest>) => Promise<z.infer<typeof S.MediaMapCaptureCancelResponse>>;
      onCaptureProgress: (handler: (event: z.infer<typeof S.MediaMapCaptureProgressPayload>) => void) => Unsubscribe;
      /** `map_goto` asked the map to fly to a place. */
      onOpen: (handler: (event: z.infer<typeof S.MediaMapOpenPayload>) => void) => Unsubscribe;
    };
    reveal: (req: In<typeof S.MediaRevealRequest>) => Promise<GitOpResult>;
    ffmpegStatus: () => Promise<z.infer<typeof S.MediaFfmpegStatusResponse>>;
    export: (req: In<typeof S.MediaExportRequest>) => Promise<z.infer<typeof S.MediaExportResponse>>;
    cancelExport: (req: In<typeof S.MediaExportCancelRequest>) => Promise<GitOpResult>;
    onChanged: (handler: (event: z.infer<typeof S.MediaChangedPayload>) => void) => Unsubscribe;
    onExportProgress: (
      handler: (event: z.infer<typeof S.MediaExportProgressPayload>) => void,
    ) => Unsubscribe;
    /** Docs (Theme B) — AI edit and md/html/pdf export, neither needing ffmpeg. */
    doc: {
      edit: (req: In<typeof S.MediaDocEditRequest>) => Promise<z.infer<typeof S.MediaDocEditResponse>>;
      export: (
        req: In<typeof S.MediaDocExportRequest>,
      ) => Promise<z.infer<typeof S.MediaDocExportResponse>>;
    };
  };

  /**
   * The onboarding kit's Setup/Update leaves (Phase 49). `plan` reads the
   * template tree and the target repo and writes nothing — safe to call
   * unprompted, the same posture as `diag.detect`. `apply` writes only the
   * exact paths the renderer is holding an approved plan for.
   */
  scaffold: {
    plan: (
      req: In<typeof S.ScaffoldPlanRequest>,
    ) => Promise<z.infer<typeof S.ScaffoldPlanResponse>>;
    apply: (
      req: In<typeof S.ScaffoldApplyRequest>,
    ) => Promise<z.infer<typeof S.ScaffoldApplyResponse>>;
    installUserSkills: (
      req?: In<typeof S.InstallUserSkillsRequest>,
    ) => Promise<z.infer<typeof S.InstallUserSkillsResponse>>;
    /** The open repo's own agent skills, read off each `SKILL.md`'s frontmatter. */
    listRepoSkills: (
      req: In<typeof S.ListRepoSkillsRequest>,
    ) => Promise<z.infer<typeof S.ListRepoSkillsResponse>>;
    /**
     * Bundled, repo and user skills, merged and labelled by source — the
     * Loops composer's skill-field suggestions.
     */
    listKnownSkills: (
      req: In<typeof S.ListKnownSkillsRequest>,
    ) => Promise<z.infer<typeof S.ListKnownSkillsResponse>>;
  };

  /**
   * Everything the dashboard draws, in one payload.
   *
   * A single method rather than one per widget: the figures are seven foldings
   * of a single history traversal, and splitting them would mean each widget
   * walking the same log independently. `withChurn` is the one knob, because
   * `--numstat` costs far more than the rest put together.
   */
  stats: {
    summary: (req: In<typeof S.StatsSummaryRequest>) => Promise<RepoStats>;
  };

  /**
   * A repository's own test suites — discovered, trusted per suite, and run.
   *
   * `discover` is safe unprompted, like `diag.detect` — it reads the
   * filesystem and executes nothing. `run` is the second surface in the app
   * that spawns a repository's own binary; it resolves with a run id
   * immediately rather than waiting for the process to exit, and the result
   * arrives on `onOutput`/`onResult` — a suite can run for minutes and the
   * Tests view has to show it working, not hang on one invoke.
   */
  tests: {
    discover: (
      req: In<typeof S.TestsDiscoverRequest>,
    ) => Promise<z.infer<typeof S.TestsDiscoverResponse>>;
    trustStatus: (
      req: In<typeof S.TestsTrustStatusRequest>,
    ) => Promise<z.infer<typeof S.TestsTrustStatusResponse>>;
    /** Approve the exact suite the user was shown, by its current fingerprint. */
    trust: (req: In<typeof S.TestsTrustRequest>) => Promise<z.infer<typeof S.TestsTrustResponse>>;
    untrust: (
      req: In<typeof S.TestsUntrustRequest>,
    ) => Promise<z.infer<typeof S.TestsUntrustResponse>>;
    run: (req: In<typeof S.TestsRunRequest>) => Promise<z.infer<typeof S.TestsRunResponse>>;
    cancel: (req: In<typeof S.TestsCancelRequest>) => void;
    onOutput: (handler: (e: z.infer<typeof S.TestsOutputEvent>) => void) => Unsubscribe;
    onResult: (handler: (e: z.infer<typeof S.TestsResultEvent>) => void) => Unsubscribe;
  };

  watch: {
    onEvent: (handler: (e: WatchEvent) => void) => Unsubscribe;
  };

  /**
   * The renderer-owned settings main needs to run its own timers (Phase 84
   * Theme B.4) — currently just auto-fetch. `ui-store` stays the sole owner;
   * this is a one-way mirror, fire-and-forget like `workflow.setDefaults`.
   */
  settings: {
    /** Push the current snapshot. Called on every change, and once on boot. */
    sync: (req: In<typeof S.SettingsSyncRequest>) => void;
  };

  /**
   * Background sync health (Phase 84 Themes B/C) — one push per repo per
   * source (`fetch`'s scheduler, `forge`'s poller) whenever a failure starts,
   * clears, or a backoff window changes. Feeds Theme I's liveness dot.
   */
  sync: {
    onStatus: (handler: (e: SyncStatusEvent) => void) => Unsubscribe;
  };

  /** Native menu items dispatch the same CommandIds as the keybinding service. */
  menu: {
    onCommand: (handler: (id: CommandId) => void) => Unsubscribe;
  };

  cli: {
    status: () => Promise<z.infer<typeof S.CliStatusResponse>>;
    install: (req: In<typeof S.CliInstallRequest>) => Promise<z.infer<typeof S.CliInstallResponse>>;
    uninstall: () => Promise<z.infer<typeof S.CliUninstallResponse>>;
  };

  update: {
    check: () => void;
    download: () => void;
    restart: () => void;
    setChannel: (req: In<typeof S.UpdateSetChannelRequest>) => void;
    onState: (handler: (state: z.infer<typeof S.UpdateStateSchema>) => void) => Unsubscribe;
    /**
     * This version's changelog section from the public mirror repo.
     *
     * Fetched in main rather than by the renderer, and not because the renderer
     * cannot reach the network: it is loaded from `file://` in the packaged
     * build, so a cross-origin fetch would need the CSP widened for one string
     * of markdown. Main already owns every other outbound request this app makes.
     */
    releaseNotes: (
      req: In<typeof S.ReleaseNotesRequest>,
    ) => Promise<z.infer<typeof S.ReleaseNotesResponse>>;
  };

  /**
   * Dev-side startup instrumentation — Phase 36 Theme A. Not a product surface.
   *
   * `enabled` is resolved in the PRELOAD, where `process.env` is still
   * reachable; the renderer cannot read env itself, and making it ask main over
   * IPC would cost a round-trip on the very boot this measures. With the flag
   * unset the renderer skips both `performance.mark` and the send, so an
   * ordinary run pays one boolean check per mark site.
   *
   * `mark` is fire-and-forget like `pty.input`: a mark nobody answers is the
   * point, and awaiting one would perturb the thing being timed.
   */
  perf: {
    enabled: boolean;
    mark: (m: PerfMark) => void;
  };

  /**
   * Crash reporting — Phase 65.
   *
   * The renderer's only route to a durable record. Until this group there was
   * none: `no-console: 'error'` in `packages/app` (correctly) forbids
   * `console.error`, and a packaged user has no DevTools to read it in anyway,
   * so a renderer throw reached nothing at all.
   *
   * `error` is fire-and-forget for the reason `perf.mark` is: the sender may be
   * seconds from a `render-process-gone` reload, and there is no answer worth
   * blocking on. The other three are `invoke`s serving the user-facing half —
   * where the log is, what to paste, and open it in Finder.
   */
  report: {
    error: (report: In<typeof S.ErrorReportSchema>) => void;
    logPath: () => Promise<z.infer<typeof S.ReportLogPathResponse>>;
    bundle: () => Promise<z.infer<typeof S.ReportBundleResponse>>;
    /** Takes no path — main reveals the file it already knows. */
    reveal: () => Promise<GitOpResult>;
    /**
     * File an issue on the app's own public tracker — Phase 93.
     *
     * Always targets `bilo-io/midnite-apps` (`APP_ISSUES_REPO`), never the
     * active repo — see `features/report/main/app-issue.ts`. `invoke`-shaped, unlike `error`
     * above: a submission has a real answer (the created issue's URL, or why
     * it failed) that a composer dialog waits on.
     */
    submitIssue: (
      req: In<typeof S.AppIssueSubmitRequestSchema>,
    ) => Promise<z.infer<typeof S.AppIssueSubmitResultSchema>>;
    /** Is `gh` installed and signed in? The dialog's Submit-or-Continue-on-GitHub switch. */
    ghStatus: () => Promise<z.infer<typeof S.ReportGhStatusResponse>>;
    /** Open a midnite-apps issue page (the prefilled form, a filed issue) — nothing else. */
    openUrl: (req: In<typeof S.ReportOpenUrlRequest>) => Promise<z.infer<typeof S.ReportOpenUrlResponse>>;
    /** Copy report: title and body onto the system clipboard, main-side (`file://` has no `navigator.clipboard`). */
    copy: (req: In<typeof S.ReportCopyRequest>) => Promise<z.infer<typeof S.ReportCopyResponse>>;
    /**
     * Main asks the dialog to open — a native Help menu item (`EVENT_CHANNELS.reportOpen`).
     * Optional: Studio opens it through `app.reportIssue` on `menu.onCommand` instead.
     */
    onOpen?: (handler: () => void) => Unsubscribe;
  };

  systemHealth: () => Promise<z.infer<typeof S.SystemHealthResponse>>;
  /** Per-session and per-agent token totals from the agents' own transcripts (Monitor). */
  monitorAgentUsage?: () => Promise<z.infer<typeof S.MonitorAgentUsageResponse>>;
  /**
   * Hand the user to another app (Phase 113): main opens the `midnite://open` link for the
   * launcher's router. Optional — an app whose preload does not carry it hands off nothing.
   */
  handoff?: {
    open: (req: In<typeof S.HandoffOpenRequest>) => Promise<z.infer<typeof S.HandoffOpenResponse>>;
    /** Coder's agent-run hand-off (Phase 113 Theme O): who could receive it. Absent where nothing sends one. */
    runReceiver?: () => Promise<z.infer<typeof S.HandoffRunReceiverResponse>>;
  };
  systemHealthStartSshAgent?: () => Promise<z.infer<typeof S.SystemHealthStartSshAgentResponse>>;

  /**
   * The setup overlay's catalogue probe (Phase 98 Theme D). Takes catalogue
   * ids, never binary names — main resolves each id against `SETUP_CATALOGUE`
   * and drops one it does not know. Installing is not on this bridge at all:
   * the renderer types a brew line into a visible terminal instead.
   */
  setup: {
    probe: (req: In<typeof SetupProbeRequest>) => Promise<SetupProbeResponse>;
    /** Reveal a tool's binary in Finder. A hand-off outcome, never throws. */
    reveal: (req: In<typeof SetupRevealRequest>) => Promise<SetupRevealResponse>;
  };

  /** The global git identity (Phase 98 Theme F) — `git config --global`, `GitOpResult`-wrapped. */
  gitIdentity: {
    get: () => Promise<z.infer<typeof GitIdentityGetResponse>>;
    set: (req: In<typeof GitIdentitySetRequest>) => Promise<z.infer<typeof GitIdentitySetResponse>>;
  };
  /** Installed RAM (Phase 98 Theme I). */
  systemMemory: () => Promise<SystemMemoryResponse>;
  /** The security layer's renderer-facing calls (Phase 121). */
  security: {
    /** Scores a draft attachment, forge body or page text for injection signals, in main. Never rejects. */
    scanContent: (req: SecurityScanContentRequest) => Promise<SecurityScanContentResponse>;
  };

  /**
   * Ollama (Phase 96 Theme B) — the main-side client and its streamed pull
   * queue. `status` is a plain probe (unreachable is data); every other call
   * that touches the daemon returns a `GitOpResult`. `pull` resolves
   * immediately with a `pullId`; its progress arrives on `onPullProgress`,
   * keyed by that same id, until a `done: true` event closes it out.
   */
  ollama: {
    status: () => Promise<z.infer<typeof S.OllamaStatusResponse>>;
    list: () => Promise<z.infer<typeof S.OllamaListResponse>>;
    show: (req: In<typeof S.OllamaShowRequest>) => Promise<z.infer<typeof S.OllamaShowResponse>>;
    ps: () => Promise<z.infer<typeof S.OllamaPsResponse>>;
    pull: (req: In<typeof S.OllamaPullRequest>) => Promise<z.infer<typeof S.OllamaPullResponse>>;
    pullCancel: (
      req: In<typeof S.OllamaPullCancelRequest>,
    ) => Promise<z.infer<typeof S.OllamaPullCancelResponse>>;
    delete: (req: In<typeof S.OllamaDeleteRequest>) => Promise<z.infer<typeof S.OllamaDeleteResponse>>;
    create: (req: In<typeof S.OllamaCreateRequest>) => Promise<z.infer<typeof S.OllamaCreateResponse>>;
    unload: (req: In<typeof S.OllamaUnloadRequest>) => Promise<z.infer<typeof S.OllamaUnloadResponse>>;
    onPullProgress: (
      handler: (event: z.infer<typeof S.OllamaPullProgressPayload>) => void,
    ) => Unsubscribe;
    /** Theme C — the persisted host override + default model. */
    settings: {
      get: () => Promise<z.infer<typeof S.OllamaSettingsGetResponse>>;
      set: (
        req: In<typeof S.OllamaSettingsSetRequest>,
      ) => Promise<z.infer<typeof S.OllamaSettingsSetResponse>>;
    };
    /** The Ollama desktop app's own settings; `set` restarts the app when it is running. */
    app: {
      get: () => Promise<z.infer<typeof S.OllamaAppGetResponse>>;
      set: (req: In<typeof S.OllamaAppSetRequest>) => Promise<z.infer<typeof S.OllamaAppSetResponse>>;
    };
    /** Which featured `ollama launch` CLIs are installed; one the probe could not answer for is absent. */
    launchClis: () => Promise<z.infer<typeof S.OllamaLaunchClisResponse>>;
    /** The Mac the models run on, for judging which of them fit. */
    machine: () => Promise<z.infer<typeof S.OllamaMachineResponse>>;
    /** Loads the model if needed and measures it; the result is also kept in `settings`. */
    speedTest: (req: In<typeof S.OllamaSpeedTestRequest>) => Promise<z.infer<typeof S.OllamaSpeedTestResponse>>;
    /** Scrapes `ollama.com/search` (Theme D) — cached ~1h in main, stale-served on failure. */
    search: (req: In<typeof S.OllamaSearchRequest>) => Promise<z.infer<typeof S.OllamaSearchResponse>>;
    /** The cloud catalogue (Theme F) — `ollama.com/api/tags`, key-authenticated when set. */
    cloudList: () => Promise<z.infer<typeof S.OllamaCloudListResponse>>;
    /** Whether the local daemon can already reach a `:cloud` model. */
    signInStatus: () => Promise<z.infer<typeof S.OllamaSignInStatusResponse>>;
  };

  /**
   * The Workspace Optimizer (Phase 59) — Smart Scan/Storage, the widened
   * process table, kill, and GPU stats. Gated behind a default-off setting;
   * see `Settings ▸ Workspace Optimizer`.
   */
  optimizer: {
    /** Walks every registered repo/worktree plus one optional extra root. */
    scan: (
      req: In<typeof S.OptimizerScanRequest>,
    ) => Promise<z.infer<typeof S.OptimizerScanResponse>>;
    /** `{done, total}` — driven by the walk itself, not a timer. */
    onScanProgress: (
      handler: (event: z.infer<typeof S.OptimizerScanProgressEventSchema>) => void,
    ) => Unsubscribe;
    /** Re-validates each path before moving it to the trash. */
    clean: (
      req: In<typeof S.OptimizerCleanRequest>,
    ) => Promise<z.infer<typeof S.OptimizerCleanResponse>>;
    processes: () => Promise<z.infer<typeof S.OptimizerProcessesResponse>>;
    /** `expectArgv` guards against a recycled PID between render and confirm. */
    kill: (
      req: In<typeof S.OptimizerKillRequest>,
    ) => Promise<z.infer<typeof S.OptimizerKillResponse>>;
    gpu: () => Promise<z.infer<typeof S.OptimizerGpuResponse>>;
    /** Read-only: walks ~/.Trash plus every mounted volume's own Trash. Never a delete target. */
    trashSummary: () => Promise<z.infer<typeof S.OptimizerTrashSummaryResponse>>;
    /** Fixed `osascript` argv, no parameters. Gated three ways in the renderer. */
    emptyTrash: () => Promise<z.infer<typeof S.OptimizerTrashEmptyResponse>>;

    /**
     * System-wide tool caches (Phase 73) — a hand-written, allowlist-only
     * registry outside `knownRoots()` entirely, never widened from it. See
     * `system-cache-registry.ts`'s own docblock for why this is a completely
     * separate confinement primitive.
     */
    /** Labels/producers/ecosystem only, no paths — the renderer may not import
     *  `packages/desktop`, so this is the only way it learns the catalogue. */
    systemCatalogue: () => Promise<z.infer<typeof S.OptimizerSystemCatalogueResponse>>;
    systemScan: (
      req: In<typeof S.OptimizerSystemScanRequest>,
    ) => Promise<z.infer<typeof S.OptimizerSystemScanResponse>>;
    onSystemScanProgress: (
      handler: (event: z.infer<typeof S.OptimizerSystemScanProgressEventSchema>) => void,
    ) => Unsubscribe;
    /** Names `entryIds` only — main re-resolves and re-confines fresh, never a raw path. */
    systemClean: (
      req: In<typeof S.OptimizerSystemCleanRequest>,
    ) => Promise<z.infer<typeof S.OptimizerSystemCleanResponse>>;
    /** Runs one `DEFAULT_RECLAIM_COMMANDS` entry by `entryId` — Theme D. */
    systemReclaim: (
      req: In<typeof S.OptimizerSystemReclaimRequest>,
    ) => Promise<z.infer<typeof S.OptimizerSystemReclaimResponse>>;
    /** Phase 148 E: what a broker-dir sweep would delete, with sizes. Deletes nothing. */
    brokerSweepPlan: () => Promise<z.infer<typeof S.OptimizerBrokerSweepPlanResponse>>;
    /** Phase 148 E: unlink the named leftovers that are still stale. */
    brokerSweep: (
      req: In<typeof S.OptimizerBrokerSweepRequest>,
    ) => Promise<z.infer<typeof S.OptimizerBrokerSweepResponse>>;
    /** Phase 148 C: what Free RAM would end or discard, with RSS. Signals nothing. */
    freeRamPlan: () => Promise<z.infer<typeof S.OptimizerFreeRamPlanResponse>>;
    /** Phase 148 C: end the confirmed candidates and report the RSS actually freed. */
    freeRam: (req: In<typeof S.OptimizerFreeRamRequest>) => Promise<z.infer<typeof S.OptimizerFreeRamResponse>>;
  };

  protocol: {
    onDeepLink: (handler: (e: z.infer<typeof S.DeepLinkEventSchema>) => void) => Unsubscribe;
  };

  /** Phase 91 Theme D: the lock screen's authority, held in main. */
  lock: {
    /** The screen is now locked / unlocked. While locked, window reload is refused. */
    set: (locked: boolean) => void;
    get: () => Promise<z.infer<typeof S.LockStateSchema>>;
    /** Set (`string`) or clear (`null`) the passcode; main stores only a salted scrypt hash. */
    setPasscode: (code: string | null) => Promise<void>;
    /** Whether `code` matches. The expected value is never sent to the renderer. */
    verify: (code: string) => Promise<boolean>;
  };

  window: {
    minimize: () => void;
    toggleMaximize: () => void;
    close: () => void;
    getState: () => Promise<z.infer<typeof S.WindowStateSchema>>;
    onStateChange: (handler: (state: z.infer<typeof S.WindowStateSchema>) => void) => Unsubscribe;
    /** `false` for a plain reload, `true` to bypass the HTTP cache. */
    reload: (hard: boolean) => void;
    /** Zoom the host window's own renderer — see {@link S.WindowZoomRequest}. */
    zoom: (req: In<typeof S.WindowZoomRequest>) => void;
    /** Detach a panel role into its own window, creating it if needed. */
    detach: (req: In<typeof S.WindowDetachRequest>) => void;
    /** Re-dock a popout's panel and close the popout. */
    dock: (req: In<typeof S.WindowDockRequest>) => void;
    /** Focus (and un-minimize) the window hosting a role. */
    focusRole: (req: In<typeof S.WindowFocusRoleRequest>) => void;
    /** Every currently-open window, main included. */
    list: () => Promise<WindowDescriptor[]>;
    /** The open-window list changed. */
    onWindowsChanged: (handler: (e: z.infer<typeof S.WindowsChangedEvent>) => void) => Unsubscribe;
    /** Fire-and-forget: ask main to rebroadcast a sync message to every other window. */
    relay: (message: z.infer<typeof S.WindowRelayMessage>) => void;
    /** A `relay` message from another window, rebroadcast by main. */
    onRelayed: (handler: (message: z.infer<typeof S.WindowRelayMessage>) => void) => Unsubscribe;
    /**
     * Fire-and-forget: tell main which repo this window is showing right now
     * (Theme D) — `null` for none. Call on mount and again on every
     * `selectedRepoId` change; `listWindows()`/`list()` above answers with
     * whatever this window last reported.
     */
    reportRepo: (req: In<typeof S.WindowReportRepoRequest>) => void;
  };

  /**
   * This window's own role — `'main'` for the primary window, or the popout
   * role it was created with. A scalar, not a channel: it never changes for
   * the life of the renderer and is read from `additionalArguments` at
   * preload time (see `WINDOW_ROLE_ARG`).
   */
  windowRole: WindowRole;

  /** Implements `@bilo-io/shell`'s WindowChromeBridge for <TitleBar>. */
  windowChrome: WindowChromeBridge;

  /**
   * The Database view's connections and streaming query runner (Phase 61).
   *
   * `listConnections` returns the plain array like `repos.list` — a read of
   * the non-secret connections store, which degrades to `[]` rather than
   * failing. Everything that can fail (a bad host, a wrong password) answers
   * `DbOpResult`, never a thrown rejection.
   *
   * `queryStart`/`queryCancel` mirror `log.start`/`log.cancel` exactly:
   * `start` resolves `void` immediately, and every result — including "the
   * connection does not exist" — arrives on `onQueryBatch`/`onQueryDone`.
   */
  db: {
    listConnections: () => Promise<ConnectionConfig[]>;
    saveConnection: (
      req: In<typeof S.DbSaveConnectionRequest>,
    ) => Promise<z.infer<typeof S.DbSaveConnectionResponse>>;
    deleteConnection: (
      req: In<typeof S.DbDeleteConnectionRequest>,
    ) => Promise<z.infer<typeof S.DbDeleteConnectionResponse>>;
    testConnection: (
      req: In<typeof S.DbTestConnectionRequest>,
    ) => Promise<z.infer<typeof S.DbTestConnectionResponse>>;
    getSchema: (
      req: In<typeof S.DbGetSchemaRequest>,
    ) => Promise<z.infer<typeof S.DbGetSchemaResponse>>;
    queryStart: (req: In<typeof S.DbQueryStartRequest>) => Promise<void>;
    queryCancel: (req: In<typeof S.DbQueryCancelRequest>) => Promise<void>;
    onQueryBatch: (handler: (e: z.infer<typeof S.DbQueryBatchEvent>) => void) => Unsubscribe;
    onQueryDone: (handler: (e: z.infer<typeof S.DbQueryDoneEvent>) => void) => Unsubscribe;
  };

  /**
   * The Knowledge view's read-only surface over the active repo's own
   * `graphify-out/graph.json` (Phase 87). `getGraph` is a single `invoke`
   * that resolves once a layout exists — from `@midnite/studio-knowledge`'s
   * cache, or after a cold ForceAtlas2 pass — never a stream, because there is
   * nothing paintable until the whole thing is laid out. `onLayoutProgress`
   * fills the gap while a cold pass runs; a cache hit fires it zero times.
   * `getNodeDetail` is the click-to-open fetch: the lean graph `getGraph`
   * returns never carries `source_file`/`source_location` for all 14,881
   * nodes, so one node's detail is its own round trip, by id, on demand.
   * `checkGraph` (Theme F) is a `stat`, not a read — the rail row's own
   * "should I grey myself out" question, answered without paying for a parse
   * or a cold layout pass it may never need.
   */
  knowledge: {
    getGraph: (
      req: In<typeof S.KnowledgeGetGraphRequest>,
    ) => Promise<z.infer<typeof S.KnowledgeGetGraphResponse>>;
    getNodeDetail: (
      req: In<typeof S.KnowledgeGetNodeDetailRequest>,
    ) => Promise<z.infer<typeof S.KnowledgeGetNodeDetailResponse>>;
    checkGraph: (
      req: In<typeof S.KnowledgeCheckGraphRequest>,
    ) => Promise<z.infer<typeof S.KnowledgeCheckGraphResponse>>;
    onLayoutProgress: (
      handler: (e: z.infer<typeof S.KnowledgeLayoutProgressEvent>) => void,
    ) => Unsubscribe;
  };

  /**
   * Midnite Startup's workspace (Phase 130): one `invoke` channel with an `op` union, one method per op,
   * and `onChanged`, which fires after every write. Optional because only the Startup app (and Studio, once
   * it renders a Startup view) provides it. Ops never throw: a refusal is `{ ok: false, kind, message }`.
   */
  startup?: {
    get: () => Promise<StartupResult<StartupSnapshot>>;
    updateCompany: (req: Omit<Extract<StartupRequest, { op: 'updateCompany' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    upsertMilestone: (req: Omit<Extract<StartupRequest, { op: 'upsertMilestone' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    removeMilestone: (req: Omit<Extract<StartupRequest, { op: 'removeMilestone' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    upsertLine: (req: Omit<Extract<StartupRequest, { op: 'upsertLine' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    removeLine: (req: Omit<Extract<StartupRequest, { op: 'removeLine' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    upsertScenario: (req: Omit<Extract<StartupRequest, { op: 'upsertScenario' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    removeScenario: (req: Omit<Extract<StartupRequest, { op: 'removeScenario' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    projection: (req: Omit<Extract<StartupRequest, { op: 'projection' }>, 'op'>) => Promise<StartupResult<unknown>>;
    upsertVendor: (req: Omit<Extract<StartupRequest, { op: 'upsertVendor' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    removeVendor: (req: Omit<Extract<StartupRequest, { op: 'removeVendor' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    upsertContract: (req: Omit<Extract<StartupRequest, { op: 'upsertContract' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    removeContract: (req: Omit<Extract<StartupRequest, { op: 'removeContract' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    attachContractFile: (req: Omit<Extract<StartupRequest, { op: 'attachContractFile' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    openContractFile: (req: Omit<Extract<StartupRequest, { op: 'openContractFile' }>, 'op'>) => Promise<StartupResult<unknown>>;
    upsertCustomer: (req: Omit<Extract<StartupRequest, { op: 'upsertCustomer' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    removeCustomer: (req: Omit<Extract<StartupRequest, { op: 'removeCustomer' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    upsertInvoice: (req: Omit<Extract<StartupRequest, { op: 'upsertInvoice' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    issueInvoice: (req: Omit<Extract<StartupRequest, { op: 'issueInvoice' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    markPaid: (req: Omit<Extract<StartupRequest, { op: 'markPaid' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    voidInvoice: (req: Omit<Extract<StartupRequest, { op: 'voidInvoice' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    exportInvoicePdf: (req: Omit<Extract<StartupRequest, { op: 'exportInvoicePdf' }>, 'op'>) => Promise<StartupResult<StartupPdfExport>>;
    linkBook: (req: Omit<Extract<StartupRequest, { op: 'linkBook' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    ledgerSummary: () => Promise<StartupResult<StartupLedgerSummary>>;
    upsertFleetProjection: (req: Omit<Extract<StartupRequest, { op: 'upsertFleetProjection' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    removeFleetProjection: (req: Omit<Extract<StartupRequest, { op: 'removeFleetProjection' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    duplicateFleetProjection: (req: Omit<Extract<StartupRequest, { op: 'duplicateFleetProjection' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    upsertFleetCatalog: (req: Omit<Extract<StartupRequest, { op: 'upsertFleetCatalog' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    sendFleetProjectionToRunway: (req: Omit<Extract<StartupRequest, { op: 'sendFleetProjectionToRunway' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    unlinkFleetProjectionLines: (req: Omit<Extract<StartupRequest, { op: 'unlinkFleetProjectionLines' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    exportFleetProjectionCsv: (req: Omit<Extract<StartupRequest, { op: 'exportFleetProjectionCsv' }>, 'op'>) => Promise<StartupResult<StartupPdfExport>>;
    exportRunwayCsv: (req: Omit<Extract<StartupRequest, { op: 'exportRunwayCsv' }>, 'op'>) => Promise<StartupResult<StartupPdfExport>>;
    exportFleetProjectionPdf: (req: Omit<Extract<StartupRequest, { op: 'exportFleetProjectionPdf' }>, 'op'>) => Promise<StartupResult<StartupPdfExport>>;
    upsertInvestorUpdate: (req: Omit<Extract<StartupRequest, { op: 'upsertInvestorUpdate' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    removeInvestorUpdate: (req: Omit<Extract<StartupRequest, { op: 'removeInvestorUpdate' }>, 'op'>) => Promise<StartupResult<StartupSnapshot>>;
    draftInvestorUpdate: (req: Omit<Extract<StartupRequest, { op: 'draftInvestorUpdate' }>, 'op'>) => Promise<StartupResult<StartupInvestorDraft>>;
    exportInvestorUpdateMd: (req: Omit<Extract<StartupRequest, { op: 'exportInvestorUpdateMd' }>, 'op'>) => Promise<StartupResult<StartupPdfExport>>;
    exportInvestorUpdatePdf: (req: Omit<Extract<StartupRequest, { op: 'exportInvestorUpdatePdf' }>, 'op'>) => Promise<StartupResult<StartupPdfExport>>;
    emailInvestorUpdate: (req: Omit<Extract<StartupRequest, { op: 'emailInvestorUpdate' }>, 'op'>) => Promise<StartupResult<StartupEmailResult>>;
    getAiSettings: () => Promise<StartupResult<StartupAiSettings>>;
    setAiSettings: (req: Omit<Extract<StartupRequest, { op: 'setAiSettings' }>, 'op'>) => Promise<StartupResult<StartupAiSettings>>;
    listAiAgents: () => Promise<StartupResult<StartupAiAgent[]>>;
    testAiModel: (req: Omit<Extract<StartupRequest, { op: 'testAiModel' }>, 'op'>) => Promise<StartupResult<StartupAiTest>>;
    getAgentConsent: () => Promise<StartupResult<StartupAgentConsent>>;
    setAgentConsent: (req: Omit<Extract<StartupRequest, { op: 'setAgentConsent' }>, 'op'>) => Promise<StartupResult<StartupAgentConsent>>;
    onChanged: (handler: (e: StartupChangedEvent) => void) => Unsubscribe;
  };

  /**
   * A Postman-compatible API client (Phase 66). Collections live repo-local
   * under `.midnite/api/` in the open repository. `sendRequest` is a single
   * `invoke`, not a stream — the response body is capped before it reaches
   * here, so there is no unbounded payload to chunk the way `db`'s query
   * result is. `cancelRequest` is its own channel, keyed by `requestId`,
   * exactly as `queryCancel` is.
   */
  apiClient: {
    listCollections: (
      req: In<typeof S.ApiListCollectionsRequest>,
    ) => Promise<z.infer<typeof S.ApiListCollectionsResponse>>;
    readCollection: (
      req: In<typeof S.ApiReadCollectionRequest>,
    ) => Promise<z.infer<typeof S.ApiReadCollectionResponse>>;
    saveCollection: (
      req: In<typeof S.ApiSaveCollectionRequest>,
    ) => Promise<z.infer<typeof S.ApiSaveCollectionResponse>>;
    importCollection: (
      req: In<typeof S.ApiImportCollectionRequest>,
    ) => Promise<z.infer<typeof S.ApiImportCollectionResponse>>;
    deleteCollection: (
      req: In<typeof S.ApiDeleteCollectionRequest>,
    ) => Promise<z.infer<typeof S.ApiDeleteCollectionResponse>>;
    exportCollection: (
      req: In<typeof S.ApiExportCollectionRequest>,
    ) => Promise<z.infer<typeof S.ApiExportCollectionResponse>>;
    sendRequest: (
      req: In<typeof S.ApiSendRequestRequest>,
    ) => Promise<z.infer<typeof S.ApiSendRequestResponse>>;
    cancelRequest: (
      req: In<typeof S.ApiCancelRequestRequest>,
    ) => Promise<z.infer<typeof S.ApiCancelRequestResponse>>;
    /** Opens the native file picker for a `binary` body or a `form-data` file row (Theme D). */
    pickBinaryFile: () => Promise<z.infer<typeof S.ApiPickBinaryFileResponse>>;
    /**
     * Environments (Phase 70 Theme A) — same repo-local store, same shape.
     * `saveEnvironment`'s resolved value can be `{status:'needs-confirm', …}`
     * rather than a write: the renderer's own confirm dialog is what turns a
     * second call (`confirmed: true`) into the actual write.
     */
    listEnvironments: (
      req: In<typeof S.ApiListEnvironmentsRequest>,
    ) => Promise<z.infer<typeof S.ApiListEnvironmentsResponse>>;
    readEnvironment: (
      req: In<typeof S.ApiReadEnvironmentRequest>,
    ) => Promise<z.infer<typeof S.ApiReadEnvironmentResponse>>;
    saveEnvironment: (
      req: In<typeof S.ApiSaveEnvironmentRequest>,
    ) => Promise<z.infer<typeof S.ApiSaveEnvironmentResponse>>;
    deleteEnvironment: (
      req: In<typeof S.ApiDeleteEnvironmentRequest>,
    ) => Promise<z.infer<typeof S.ApiDeleteEnvironmentResponse>>;

    /** Phase 70 Theme D — the last N (200-capped) history rows for a repo,
     *  newest first. Recording happens as a side effect of `sendRequest`
     *  above; there is no separate "record" method on this namespace. */
    listHistory: (
      req: In<typeof S.ApiListHistoryRequest>,
    ) => Promise<z.infer<typeof S.ApiListHistoryResponse>>;
    clearHistory: (
      req: In<typeof S.ApiClearHistoryRequest>,
    ) => Promise<z.infer<typeof S.ApiClearHistoryResponse>>;

    /**
     * Phase 70 Theme B — runs a tab's Pre-request/Tests script in main's
     * sandboxed `pm.*` runner (a spawned `utilityProcess`, never main
     * itself). `{status:'needs-consent'}` means exactly that and nothing
     * ran; the caller resends with `runAnyway: true` (*Run once*) or after
     * `setScriptTrust({trusted:true})` (*Always*) to actually execute it.
     */
    runScript: (
      req: In<typeof S.ApiRunScriptRequest>,
    ) => Promise<z.infer<typeof S.ApiRunScriptResponse>>;
    /** Persists (or revokes) this machine's consent to run a collection's
     *  scripts — the marker lives in a gitignored sibling `.local.json`,
     *  never in the collection itself. */
    setScriptTrust: (
      req: In<typeof S.ApiSetScriptTrustRequest>,
    ) => Promise<z.infer<typeof S.ApiSetScriptTrustResponse>>;

    /**
     * Phase 70 Theme C — the collection runner. Resolves immediately with
     * `{status:'started'}` or `{status:'needs-consent'}` (the trust gate,
     * checked once for the whole run) — every request's result then streams
     * over `onRunProgress`, and the run's own `ApiRunSummary` arrives on
     * `onRunDone`, mirroring `db.queryStart`/`onQueryBatch`/`onQueryDone`.
     */
    runCollection: (
      req: In<typeof S.ApiRunCollectionRequest>,
    ) => Promise<z.infer<typeof S.ApiRunCollectionResponse>>;
    /** Aborts the in-flight request and stops before the next is dequeued —
     *  the remainder of the walk still emits, marked `skipped`. */
    cancelRun: (
      req: In<typeof S.ApiCancelRunRequest>,
    ) => Promise<z.infer<typeof S.ApiCancelRunResponse>>;
    onRunProgress: (handler: (e: ApiRunEvent) => void) => Unsubscribe;
    onRunDone: (handler: (e: ApiRunDoneEvent) => void) => Unsubscribe;
  };

  /**
   * The MCP server's own Settings surface (Phase 57 Themes E, F) — the enable
   * flag, live status, and the last-50 audit ring. The tool socket itself is a
   * separate Unix-socket transport (`main/mcp/server.ts`) this bridge never
   * touches; this is only the switch and the diagnostics readout.
   */
  mcp: {
    get: () => Promise<z.infer<typeof S.McpGetResponse>>;
    set: (req: In<typeof S.McpSetRequest>) => Promise<z.infer<typeof S.McpSetResponse>>;
    /** Pulled on an interval while the Settings page is open, never pushed. */
    calls: () => Promise<z.infer<typeof S.McpCallsResponse>>;
  };

  /**
   * The agent audit trail (Phase 121 Theme G): a window of the durable NDJSON trail for the Audit tab,
   * and an export of it, redacted, to a path the user picks in a main-side save dialog.
   */
  agentAudit: {
    list: (req: In<typeof S.AgentAuditListRequest>) => Promise<z.infer<typeof S.AgentAuditListResponse>>;
    export: (req: In<typeof S.AgentAuditExportRequest>) => Promise<z.infer<typeof S.AgentAuditExportResponse>>;
  };

  /**
   * The agent breaker (Phase 121 Theme F): a session that trips a rate or spend limit is interrupted in
   * main and announced here; the notification's Resume / Stop / Raise buttons answer through `resolve`.
   */
  agentLimits: {
    onTripped: (handler: (trip: AgentLimitTrip) => void) => Unsubscribe;
    resolve: (req: In<typeof S.AgentLimitResolveRequest>) => Promise<GitOpResult<Record<string, never>>>;
  };

  /**
   * The MCP allowlist (Phase 121 Theme C): the servers a repo's agents will load with their trust verdicts,
   * and the Approve button's answer. Discovery is read-only; approval writes only the app's own allowlist.
   */
  mcpTrust: {
    list: (req: In<typeof S.McpTrustListRequest>) => Promise<GitOpResult<z.infer<typeof S.McpTrustListResponse>>>;
    approve: (req: In<typeof S.McpTrustApproveRequest>) => Promise<GitOpResult<Record<string, never>>>;
  };

  /**
   * What the companion knows before it says anything (Phase 79 Theme B).
   *
   * Both calls are read-only and always resolve — a forge that cannot be
   * reached comes back with `openPulls: null`, not a rejection, because a
   * greeting that stalls on a network timeout is worse than one that admits a
   * field is missing. Neither needs the MCP *server* enabled: main composes
   * the same tools in-process.
   */
  companion: {
    snapshot: (req: In<typeof S.CompanionSnapshotRequest>) => Promise<CompanionSnapshot>;
    digest: (req: In<typeof S.CompanionDigestRequest>) => Promise<CompanionDigest>;
    /**
     * One headless question to the installed agent CLI (Phase 79 Theme E) —
     * the companion's only route to a model, and it is the same CLI a pty
     * session runs, in print mode.
     *
     * The one call here that answers with an envelope rather than a value,
     * because "no CLI is installed" is a normal outcome with a spoken line of
     * its own: the companion falls back to typing the text verbatim into a
     * fresh agent session, which is the whole reason it does not need a key.
     */
    ask: (req: In<typeof S.CompanionAskRequest>) => Promise<z.infer<typeof S.CompanionAskResponse>>;

    /*
      Theme F's four. Speech *out* is absent from this bridge on purpose —
      `speechSynthesis` is a renderer API and the OS voices are already there,
      so a channel for it would be a round-trip that bought nothing. Speech
      *in* is all four of these, because the recogniser is a paid cloud
      endpoint whose key must never reach the renderer.
    */
    /**
     * One utterance's bytes in, its transcript out.
     *
     * `GitOpResult` rather than a bare string: a 401, a 429, a timeout and a
     * provider with no key configured are all *normal* outcomes the input bar
     * renders inline with a recovery step, exactly as a merge conflict is.
     */
    transcribe: (
      req: In<typeof S.CompanionTranscribeRequest>,
    ) => Promise<GitOpResult<{ text: string }>>;
    /**
     * Which providers hold a key, whether `safeStorage` works on this
     * machine, and the local model's own download health. `retry: true`
     * forces a fresh provisioning attempt after a prior download failure.
     */
    sttStatus: (
      req: In<typeof S.CompanionSttStatusRequest>,
    ) => Promise<z.infer<typeof S.CompanionSttStatusResponse>>;
    /** Store or clear a provider's key. An empty string clears. Nothing comes back but the outcome. */
    sttSet: (req: In<typeof S.CompanionSttSetRequest>) => Promise<GitOpResult>;
    /** Prove the provider reachable with one second of silence; reports the round-trip. */
    sttTest: (
      req: In<typeof S.CompanionSttTestRequest>,
    ) => Promise<GitOpResult<{ ms: number; text: string }>>;
    /**
     * Synthesize one chunk of text through the local voice engine (Phase 80
     * Theme C) — `speaker.ts`'s primary path, falling back to `speechSynthesis`
     * on `{ok:false}` (missing native module, unsupported platform, or a
     * synthesis failure).
     */
    ttsSynthesize: (
      req: In<typeof S.CompanionTtsSynthesizeRequest>,
    ) => Promise<GitOpResult<{ audio: Uint8Array; mime: string }>>;
    /**
     * Which engine is speaking right now, and why it fell back if it has
     * (Phase 80 Theme C follow-up). `retry: true` forces a fresh provisioning
     * attempt after a prior download failure.
     */
    ttsStatus: (
      req: In<typeof S.CompanionTtsStatusRequest>,
    ) => Promise<z.infer<typeof S.CompanionTtsStatusResponse>>;
    /**
     * Drop whatever the local voice engine has queued but not yet started —
     * `createLocalSpeaker.cancel()`'s companion to its own `AudioBufferSourceNode.stop()`
     * and local-queue clear. One-way: nothing comes back.
     */
    ttsCancel: () => void;
    /**
     * Settings' "Reload local engine" control (Ad Hoc: recover from a
     * crashed worker without restarting the app) — tears down the current
     * `tts-broker.ts` worker (if any) and forks a fresh one, answering with
     * that worker's own `ttsStatus` shape rather than a status vocabulary of
     * its own. Call sites still reach it with `?.()` — `ttsCancel`'s own
     * precedent — so a bridge from an older preload build (version skew, a
     * test harness that hasn't grown the method yet) degrades to "the
     * button does nothing" rather than throwing.
     */
    ttsReload: (
      req: In<typeof S.CompanionTtsReloadRequest>,
    ) => Promise<z.infer<typeof S.CompanionTtsStatusResponse>>;
    /**
     * Whether the local voice's model is downloaded (Phase 109 Theme F's
     * audition), answered from disk without spawning the TTS worker. Reached
     * with `?.()` like `ttsReload`, so an older preload reads as "unknown".
     */
    ttsModelOnDisk: () => Promise<z.infer<typeof S.CompanionTtsModelOnDiskResponse>>;

    /**
     * Phase 81 Theme F's one new pair — the tree's first main→renderer
     * request/reply. The main window subscribes with `onUiRequest`, runs the
     * action through the same `resolveNavigation`/`runCommand` path Themes
     * B/C use (`features/companion/ui-requests.ts`), and answers with
     * `uiReply`. A popout never receives a request — `ui-bridge.ts` always
     * targets `getMainWindow()` — so `onUiRequest` is only ever subscribed
     * from the main window's own `app.tsx`.
     */
    onUiRequest: (handler: (req: z.infer<typeof S.CompanionUiRequestSchema>) => void) => Unsubscribe;
    /** One-way: main is already holding a pending promise keyed by `id`, so nothing needs to come back from `send`. */
    uiReply: (reply: z.infer<typeof S.CompanionUiReplySchema>) => void;
  };

  /**
   * The tool-call policy's approval card (Phase 121 Theme B): main raises a call that needs a human to every
   * window, the first answer wins, and the rest are told to drop the card. One call, one card, never a batch.
   */
  toolApproval: {
    onRequested: (handler: (request: ToolApprovalRequest) => void) => Unsubscribe;
    onResolved: (handler: (resolved: ToolApprovalResolved) => void) => Unsubscribe;
    answer: (req: In<typeof S.ToolApprovalAnswerRequest>) => Promise<GitOpResult<Record<string, never>>>;
    hookInfo: () => Promise<GitOpResult<ToolApprovalHookInfo>>;
  };

  /** Confined sessions (Phase 121 Theme E): is `sandbox-exec` usable, and are new sessions confined by default. */
  confinement: {
    status: () => Promise<z.infer<typeof S.ConfinementStatusResponse>>;
  };
};

declare global {
  interface Window {
    /**
     * Injected by the preload script. Always present in the Electron renderer;
     * typed as optional so a plain-browser vitest/jsdom run can assert on its
     * absence instead of crashing at import time.
     */
    midniteStudio?: MidniteStudioBridge;
  }
}

/**
 * The capture region overlay's whole bridge (Phase 113 Theme K slice 2) — `window.midniteCaptureOverlay`
 * in the overlay window, and nothing else: its preload exposes no `midniteStudio`. Each call carries the
 * window's one-time token (`CAPTURE_OVERLAY_ARG`), which the preload reads and the page never sees.
 */
export type CaptureOverlayBridge = {
  frame: () => Promise<z.infer<typeof S.CaptureOverlayFrameResponse>>;
  confirm: (rect: In<typeof S.CaptureOverlayConfirmRequest>['rect']) => Promise<z.infer<typeof S.CaptureOverlayConfirmResponse>>;
  cancel: () => Promise<GitOpResult>;
};
