import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { failure, ok, redactRecord, type ForgeHostRunnerSandboxStatus, type ForgeHostRunnersStatus, type GitOpResult } from '@midnite/studio-shared';

import { containerRuntimeFor, type ContainerRuntime } from '../container/container-runtime';
import type { ContainerExec } from '../container/exec-port';
import { FORGE_IMAGES, imageReference } from '../container/forge-images';
import { DEFAULT_FORGE_PORT, defaultForgeRoot, forgeAccountKey } from '../container/forgejo-config';
import type { ForgeHostVault } from '../container/forgejo-secrets';
import type { ForgejoStatus } from '../container/forgejo-supervisor';
import type { ContainerRuntimeKind } from '../container/runtime-detect';
import { storageDefaultRoot } from '../storage/storage-layout';
import type { LocalForgeEndpoint } from '../expose/local-trust';
import type { ArtifactQuarantineDeps } from './artifact-quarantine';
import { createForgejoAdminApi, type ForgejoAdminApi } from './forgejo-admin-api';
import { artifactQuarantineDeps, downloadRunArtifacts, type ArtifactHttp, type RunArtifactsResult } from './run-artifacts';
import {
  defaultRunnerRoot,
  RUNNER_CONTAINER_NAME,
  RUNNER_NAME,
  runnerForgeUrl,
  runnerRegistrationFile,
  runnerRunSpec,
  SANDBOX_RUNNER_LABELS,
  sandboxRepoRunnerLabels,
} from './runner-config';
import {
  SANDBOX_REPO_RUNNER_PREFIX,
  sandboxProxyPasswd,
  sandboxProxyPasswdFile,
  sandboxRepoRunnerName,
  sandboxRepoRunnerRoot,
  sandboxRepoRunnersFile,
  SANDBOX_EXECUTOR_NAME,
  SANDBOX_NETWORK,
  SANDBOX_PROXY_NAME,
  sandboxCertsDir,
  sandboxClientCertFile,
  sandboxExecutorSpec,
  sandboxFingerprintFile,
  sandboxGuarantees,
  sandboxProxySpec,
  sandboxRedactLog,
  sandboxRunnerConfig,
  sandboxRunnerConfigFile,
  sandboxSquidConfigFile,
} from './runner-sandbox';
import { sandboxFingerprint, sandboxPlan, sandboxPlanSquidConfig, type SandboxChoice, type SandboxPlan } from './runner-sandbox-plan';

/**
 * The Forgejo runner supervisor (Phase 119 Theme D): once the forge is running, make sure one runner is
 * registered to it and running, through the same {@link ContainerRuntime} port the forge uses; stop it when
 * the forge stops. Headless and main-side; every process goes through the injected exec port and every HTTP
 * request through the injected admin API, so it is tested with neither a runtime nor a forge.
 *
 * Lifecycle is tied by {@link RunnerSupervisor.syncWithForge}, which the app wires to the forge
 * supervisor's `onStatus`: forge `running` starts the runner, `stopping`/`stopped`/`failed` stops it. Calls
 * are serialised and none throws.
 */

export type RunnerState = 'idle' | 'starting' | 'running' | 'stopping' | 'stopped' | 'failed' | 'unsupported';
export type RunnerStatus = { state: RunnerState; message: string | null };

export type RunnerSupervisorOptions = {
  exec: ContainerExec;
  vault: ForgeHostVault;
  /** The forge supervisor's status, read on every call (its runtime is the one the runner uses). */
  forgeStatus: () => ForgejoStatus;
  runtimeFor?: (kind: ContainerRuntimeKind, exec: ContainerExec) => ContainerRuntime;
  /** Builds the admin client for a token. */
  adminApi?: (token: string) => ForgejoAdminApi;
  ensureDir?: (path: string) => Promise<void>;
  fileExists?: (path: string) => Promise<boolean>;
  removeFile?: (path: string) => Promise<void>;
  root?: string;
  /** The runner's folder now (Theme J), asked on every start; wins over `root`. */
  resolveRoot?: () => Promise<string>;
  port?: number;
  image?: string;
  /** One line per step. Never a token. */
  log?: (line: string) => void;
  onStatus?: (status: RunnerStatus) => void;
  /**
   * The forge as this Mac's own clients reach it, read on every call (Theme K.6). Absent or null (the loopback
   * forge): plain `http://127.0.0.1`, as before. LAN mode returns the HTTPS endpoint with the local CA pinned.
   */
  localEndpoint?: () => LocalForgeEndpoint | null;
  /**
   * Theme E, opt-in: whether the runner is sandboxed, with its allowlist and caps, read at each start. Absent, or
   * `enabled: false` (the default): the Theme D runner, unchanged. Enabled without a list or caps: the default
   * allowlist and 2 cores / 4 GB / 60 min.
   */
  sandbox?: () => Promise<SandboxChoice>;
  writeFile?: (path: string, content: string) => Promise<void>;
  /** Reads a small text file; `null` when it is absent. */
  readFile?: (path: string) => Promise<string | null>;
  /** Where downloaded run artefacts go (Theme E): `~/Midnite/Git/artifacts` unless the storage root moved. */
  resolveArtifactsRoot?: () => Promise<string>;
  /** The artefact download's HTTP and quarantine seams, for tests. */
  artifactHttp?: ArtifactHttp;
  artifactQuarantine?: ArtifactQuarantineDeps;
  /** Waits between polls for the executor's client certificate. */
  sleep?: (ms: number) => Promise<void>;
  executorImage?: string;
  proxyImage?: string;
};

export type { SandboxChoice };

export interface RunnerSupervisor {
  status(): RunnerStatus;
  start(): Promise<GitOpResult>;
  stop(): Promise<GitOpResult>;
  /** Follow the forge: running starts the runner, anything that ends it stops the runner. */
  syncWithForge(forge: ForgejoStatus): void;
  /** The dashboard's runners row, read from the forge. */
  row(): Promise<ForgeHostRunnersStatus>;
  /** The dashboard's sandbox section (Theme E); undefined while the sandbox is off or no runtime is known. */
  sandboxStatus(): Promise<ForgeHostRunnerSandboxStatus | undefined>;
  /** Unregisters a runner from the forge; if it is the local one, stops its container and forgets its registration. */
  remove(id: number): Promise<GitOpResult>;
  runs(owner: string, repo: string): ReturnType<ForgejoAdminApi['recentRuns']>;
  /** Theme E: downloads a run's artefacts into `<artifacts>/<run>/`, quarantined with a SHA-256 manifest. */
  downloadArtifacts(owner: string, repo: string, runId: number): Promise<GitOpResult<RunArtifactsResult>>;
}

/** How long the executor gets to write its TLS certificates on first start. */
const EXECUTOR_READY_POLLS = 60;
const EXECUTOR_READY_INTERVAL_MS = 1000;

/** The sandbox's containers, stopped runner first so no job is mid-flight when its executor goes. */
const SANDBOX_CONTAINERS = [RUNNER_CONTAINER_NAME, SANDBOX_EXECUTOR_NAME, SANDBOX_PROXY_NAME] as const;

/** Apple's `container` has no Docker API for the runner to drive job containers through. */
const NEEDS_DOCKER_SOCKET: ReadonlySet<ContainerRuntimeKind> = new Set(['docker', 'colima']);

export function createRunnerSupervisor(options: RunnerSupervisorOptions): RunnerSupervisor {
  const runtimeFor = options.runtimeFor ?? containerRuntimeFor;
  const ensureDir = options.ensureDir ?? ((p: string) => mkdir(p, { recursive: true, mode: 0o700 }).then(() => undefined));
  const fileExists = options.fileExists ?? ((p: string) => stat(p).then(() => true, () => false));
  const removeFile = options.removeFile ?? ((p: string) => rm(p, { force: true }));
  const port = options.port ?? DEFAULT_FORGE_PORT;
  let root = options.root ?? defaultRunnerRoot(defaultForgeRoot());
  const image = options.image ?? imageReference(FORGE_IMAGES.runner);
  const rawLog = options.log ?? (() => undefined);
  // Theme E: every line this supervisor logs goes through redactRecord before it is stored or shown. (The runner's
  // own container output is not read by the app today; when it is, it goes through sandboxRedactLog too.)
  const log = (line: string): void => rawLog(sandboxRedactLog(line));
  const writeText =
    options.writeFile ??
    (async (p: string, content: string) => {
      await mkdir(dirname(p), { recursive: true, mode: 0o700 });
      await writeFile(p, content, { mode: 0o644 });
    });
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const readText = options.readFile ?? ((p: string) => readFile(p, 'utf8').catch(() => null));
  const executorImage = options.executorImage ?? imageReference(FORGE_IMAGES.executor);
  const proxyImage = options.proxyImage ?? imageReference(FORGE_IMAGES.egressProxy);
  const forgeBase = `http://127.0.0.1:${port}/`;
  const apiFor =
    options.adminApi ??
    ((token: string) => {
      const local = options.localEndpoint?.() ?? null;
      return createForgejoAdminApi(local ? { baseUrl: local.baseUrl, token, fetch: local.fetch } : { baseUrl: forgeBase, token });
    });

  let status: RunnerStatus = { state: 'idle', message: null };
  let runtime: ContainerRuntime | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const set = (state: RunnerState, message: string | null = null): void => {
    status = { state, message };
    options.onStatus?.(status);
  };
  const fail = <T = void>(message: string, state: RunnerState = 'failed'): GitOpResult<T> => {
    log(`forge-host: runner ${state}: ${message}`);
    set(state, message);
    return failure<T>(message);
  };
  const serialise = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };
  const guard = async (task: () => Promise<GitOpResult>): Promise<GitOpResult> => {
    try {
      return await task();
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
  };

  /** The admin token the forge supervisor stored, as a client; or why there is none. */
  async function admin(): Promise<{ ok: true; api: ForgejoAdminApi } | { ok: false; message: string }> {
    const read = await options.vault.read('forge-accounts', forgeAccountKey(port));
    if (!read.ok) return { ok: false, message: read.kind === 'absent' ? 'The forge has no admin token yet.' : `The vault is ${read.kind}.` };
    return { ok: true, api: apiFor(read.value) };
  }

  /**
   * Points `root` at the runner's folder now (Theme J), so what an earlier launch recorded there is read from the
   * right place. One that cannot be resolved (its volume is offline) keeps the last known folder: a start reports it
   * before it creates anything, and a stop still stops what it can.
   */
  async function locateRoot(): Promise<void> {
    if (!options.resolveRoot) return;
    try {
      root = await options.resolveRoot();
    } catch {
      // Reported by doStart's own resolve.
    }
  }

  /** The forge as the runner reaches it, and the LAN CA when there is one. */
  function forgeAddress(): { forgeUrl: string; caCertPath?: string } {
    const local = options.localEndpoint?.() ?? null;
    return local ? { forgeUrl: local.runnerUrl, caCertPath: local.caCertPath } : { forgeUrl: runnerForgeUrl(port) };
  }

  const fingerprint = (plan: SandboxPlan, caCertPath: string | undefined): string =>
    sandboxFingerprint(plan, { runnerRoot: root, runnerImage: image, executorImage, proxyImage, ...(caCertPath ? { caCertPath } : {}) });

  /** Whether the sandbox that is up was built from exactly this plan; one with no record was not. */
  const fingerprintApplied = async (plan: SandboxPlan, caCertPath: string | undefined): Promise<boolean> =>
    (await readText(sandboxFingerprintFile(root)))?.trim() === fingerprint(plan, caCertPath);

  async function doStart(): Promise<GitOpResult> {
    const forge = options.forgeStatus();
    if (forge.state !== 'running') return fail('The forge is not running, so there is nothing to register a runner to.', 'stopped');
    const kind = forge.runtime?.selected;
    if (!kind) return fail('No container runtime is selected.');
    if (!NEEDS_DOCKER_SOCKET.has(kind))
      return fail(`${kind} cannot run the Actions runner: it needs a Docker-compatible runtime (Docker or Colima).`, 'unsupported');
    set('starting');
    const rt = runtimeFor(kind, options.exec);
    runtime = rt;
    const choice = (await options.sandbox?.()) ?? { enabled: false };
    await locateRoot();
    const { forgeUrl, caCertPath } = forgeAddress();
    const planned = choice.enabled ? sandboxPlan(choice, forgeUrl) : null;
    const plan = planned?.ok ? planned.plan : null;
    // A runner that is up only counts when it matches the setting: a sandbox with no runner wrapped in it, or a
    // runner whose sandbox is missing, is torn down and rebuilt the way the setting says.
    const [runnerUp, executorUp, proxyUp] = await Promise.all(SANDBOX_CONTAINERS.map(async (n) => (await rt.state(n)) === 'running'));
    // Each repo with hosts of its own needs its own runner up too (Theme E), or the whole sandbox is rebuilt.
    const wantedRepoRunners = (plan?.grants ?? []).map(sandboxRepoRunnerName);
    const repoRunnersUp = (await Promise.all(wantedRepoRunners.map(async (n) => (await rt.state(n)) === 'running'))).every(Boolean);
    // A repo runner left from a repo since removed must go too, or its credential would keep opening its hosts.
    const recorded = await recordedRepoRunners();
    const noStrayRepoRunners = recorded.every((n) => wantedRepoRunners.includes(n));
    // Up is not enough: it may have been started with other caps or hosts, by a launch whose settings have changed since.
    const sandboxMatches = async (): Promise<boolean> => executorUp === true && proxyUp === true && plan !== null && (await fingerprintApplied(plan, caCertPath));
    if (runnerUp && repoRunnersUp && noStrayRepoRunners && (choice.enabled ? await sandboxMatches() : !executorUp && !proxyUp)) {
      set('running');
      return ok();
    }
    // Anything up here does not match the setting. Stop all of it first, so a sandbox start that then fails leaves
    // nothing serving jobs (never the plain runner, with the host socket, while the setting says sandboxed).
    if (runnerUp || executorUp || proxyUp || recorded.length > 0) {
      const stopped = await stopAll(rt);
      if (!stopped.ok) return fail(stopped.kind === 'error' ? stopped.message : 'stop failed');
      // Switched off: the sandbox's network goes with it.
      if (!choice.enabled && (executorUp || proxyUp)) await rt.removeNetwork?.(SANDBOX_NETWORK);
    }

    try {
      if (options.resolveRoot) root = await options.resolveRoot();
      await ensureDir(root);
    } catch (error) {
      return fail(`Could not create ${root}: ${error instanceof Error ? error.message : String(error)}`);
    }

    // A runner already registered (its `.runner` file is on disk) needs no token; a first run fetches one.
    let registrationToken: string | undefined;
    if (!(await fileExists(runnerRegistrationFile(root)))) {
      const a = await admin();
      if (!a.ok) return fail(a.message);
      const token = await a.api.registrationToken();
      if (!token.ok) return fail(token.kind === 'error' ? token.message : 'registration token failed');
      registrationToken = token.value;
    }

    if (planned && !planned.ok) return fail(planned.message);
    if (plan) {
      const sandboxed = await startSandbox(rt, plan);
      if (!sandboxed.ok) {
        // Leave no half-built sandbox behind: a proxy or executor that did start is stopped with the error.
        await stopAll(rt);
        return sandboxed;
      }
    }

    log(`forge-host: pulling ${image}`);
    const pulled = await rt.pull(image);
    if (!pulled.ok) return fail(pulled.kind === 'error' ? pulled.message : 'pull failed');
    const cleared = await rt.remove(RUNNER_CONTAINER_NAME);
    if (!cleared.ok) return fail(cleared.kind === 'error' ? cleared.message : 'remove failed');
    const ran = await rt.run(
      runnerRunSpec({
        image,
        root,
        forgeUrl,
        ...(registrationToken ? { registrationToken } : {}),
        ...(caCertPath ? { trust: { caCertPath } } : {}),
        ...(plan ? { sandboxed: true } : {}),
      }),
    );
    if (!ran.ok) return fail(ran.kind === 'error' ? ran.message : 'run failed');
    log('forge-host: runner started');
    if (plan) {
      if (plan.grants.length > 0) await startRepoRunners(rt, plan, caCertPath ? { caCertPath } : undefined);
      await writeText(sandboxFingerprintFile(root), `${fingerprint(plan, caCertPath)}\n`);
    }
    set('running');
    return ok();
  }

  /** The repo runners the last start recorded (Theme E). */
  async function recordedRepoRunners(): Promise<string[]> {
    const text = await readText(sandboxRepoRunnersFile(root));
    if (!text) return [];
    try {
      const parsed: unknown = JSON.parse(text);
      return Array.isArray(parsed) ? parsed.filter((n): n is string => typeof n === 'string' && n.startsWith(SANDBOX_REPO_RUNNER_PREFIX)) : [];
    } catch {
      return [];
    }
  }

  /**
   * Theme E, per-repo egress: one runner per repo with hosts of its own, registered on that repo alone, whose
   * jobs carry that repo's proxy credential. A repo whose runner cannot start (no such repo on the forge, a
   * refused token) is logged and skipped: its jobs then get the default list only, so it fails closed.
   */
  async function startRepoRunners(
    rt: ContainerRuntime,
    { forgeUrl, grants, caps, hardening }: SandboxPlan,
    trust: { caCertPath: string } | undefined,
  ): Promise<void> {
    const started: string[] = [];
    const labels = sandboxRepoRunnerLabels();
    for (const grant of grants) {
      const name = sandboxRepoRunnerName(grant);
      const repoRoot = sandboxRepoRunnerRoot(root, grant);
      try {
        await ensureDir(repoRoot);
        await writeText(sandboxRunnerConfigFile(repoRoot), sandboxRunnerConfig(caps, labels, grant, hardening));
        let registrationToken: string | undefined;
        if (!(await fileExists(runnerRegistrationFile(repoRoot)))) {
          const [owner, repo] = grant.repo.split('/') as [string, string];
          const a = await admin();
          const token = a.ok ? await a.api.repoRegistrationToken(owner, repo) : null;
          if (!token?.ok) {
            log(`forge-host: egress runner for ${grant.repo} skipped: ${!a.ok ? a.message : token?.kind === 'error' ? token.message : 'no registration token'}`);
            continue;
          }
          registrationToken = token.value;
        }
        const cleared = await rt.remove(name);
        const ran = cleared.ok
          ? await rt.run(
              runnerRunSpec({
                image,
                root: repoRoot,
                forgeUrl,
                ...(registrationToken ? { registrationToken } : {}),
                ...(trust ? { trust } : {}),
                sandboxed: true,
                repoRunner: { containerName: name, runnerName: name, labels, certsRoot: root },
              }),
            )
          : cleared;
        if (!ran.ok) {
          log(`forge-host: egress runner for ${grant.repo} skipped: ${ran.kind === 'error' ? ran.message : 'run failed'}`);
          continue;
        }
        started.push(name);
        log(`forge-host: egress runner for ${grant.repo} started (${grant.hosts.length} host(s))`);
      } catch (error) {
        log(`forge-host: egress runner for ${grant.repo} skipped: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    await writeText(sandboxRepoRunnersFile(root), `${JSON.stringify(started)}\n`);
  }

  /**
   * Theme E: the internal network, the egress proxy and the executor, then the generated runner config — all
   * before the runner itself starts, so a runner never runs outside the sandbox.
   */
  async function startSandbox(rt: ContainerRuntime, plan: SandboxPlan): Promise<GitOpResult> {
    if (!rt.ensureNetwork || !rt.connectNetwork) return fail(`${rt.kind} cannot host the runner sandbox.`, 'unsupported');
    const { caps, hardening, grants } = plan;
    // Nothing is applied until this start has finished.
    await removeFile(sandboxFingerprintFile(root));
    for (const g of sandboxGuarantees(rt.kind, hardening)) log(`forge-host: sandbox ${g.id}: ${g.status} (${g.note})`);
    log(
      `forge-host: sandbox caps: ${caps.cpus} cores, ${caps.memoryMb} MB (no swap), ${caps.timeoutMinutes} min, ${caps.pids} processes, ${caps.capacity} job(s) at once, disk ${caps.diskMb} MB (not enforced)`,
    );

    if (grants.length > 0) await writeText(sandboxProxyPasswdFile(root), sandboxProxyPasswd(grants));
    await writeText(sandboxSquidConfigFile(root), sandboxPlanSquidConfig(plan));
    await writeText(sandboxRunnerConfigFile(root), sandboxRunnerConfig(caps, SANDBOX_RUNNER_LABELS, undefined, hardening));
    await ensureDir(sandboxCertsDir(root));
    // A client cert left by the last start would pass the readiness poll before the new executor is up.
    await removeFile(sandboxClientCertFile(root));

    const network = await rt.ensureNetwork(SANDBOX_NETWORK, { internal: true });
    if (!network.ok) return fail(network.kind === 'error' ? network.message : 'network create failed');
    const steps: { image: string; name: string; spec: Parameters<ContainerRuntime['run']>[0] }[] = [
      { image: proxyImage, name: SANDBOX_PROXY_NAME, spec: sandboxProxySpec({ image: proxyImage, runnerRoot: root, ...(grants.length > 0 ? { withPasswd: true } : {}) }) },
      { image: executorImage, name: SANDBOX_EXECUTOR_NAME, spec: sandboxExecutorSpec({ image: executorImage, runnerRoot: root, caps, hardening }) },
    ];
    for (const step of steps) {
      log(`forge-host: pulling ${step.image}`);
      const pulled = await rt.pull(step.image);
      if (!pulled.ok) return fail(pulled.kind === 'error' ? pulled.message : 'pull failed');
      const cleared = await rt.remove(step.name);
      if (!cleared.ok) return fail(cleared.kind === 'error' ? cleared.message : 'remove failed');
      const ran = await rt.run(step.spec);
      if (!ran.ok) return fail(ran.kind === 'error' ? ran.message : 'run failed');
      if (step.name === SANDBOX_PROXY_NAME) {
        // The proxy starts on the default bridge (its way out), then joins the internal network (the jobs' way in).
        const joined = await rt.connectNetwork(SANDBOX_NETWORK, SANDBOX_PROXY_NAME);
        if (!joined.ok) return fail(joined.kind === 'error' ? joined.message : 'network connect failed');
      }
    }
    for (let i = 0; i < EXECUTOR_READY_POLLS; i++) {
      if (await fileExists(sandboxClientCertFile(root))) {
        const info = await rt.exec(SANDBOX_EXECUTOR_NAME, ['docker', 'info']);
        if (info.ok && info.exitCode === 0) return ok();
      }
      await sleep(EXECUTOR_READY_INTERVAL_MS);
    }
    return fail('The job executor did not write its TLS certificates in time.');
  }

  /** Stops every sandbox container that exists, runners first; one failure does not leave the others running. */
  async function stopAll(rt: ContainerRuntime): Promise<GitOpResult> {
    const failed: string[] = [];
    const repoRunners = await recordedRepoRunners();
    for (const name of [...repoRunners, ...SANDBOX_CONTAINERS]) {
      if ((await rt.state(name)) === 'absent') continue;
      const stopped = await rt.stop(name);
      if (!stopped.ok) failed.push(stopped.kind === 'error' ? stopped.message : `stop ${name} failed`);
    }
    if (failed.length === 0 && repoRunners.length > 0) await writeText(sandboxRepoRunnersFile(root), '[]\n');
    return failed.length === 0 ? ok() : failure(failed.join('; '));
  }

  async function doStop(): Promise<GitOpResult> {
    // After an app restart this supervisor holds no runtime yet: take the forge's own, so a sandbox (or runner) left
    // by the previous launch is still stopped.
    const kind = options.forgeStatus().runtime?.selected;
    const rt = runtime ?? (kind && NEEDS_DOCKER_SOCKET.has(kind) ? runtimeFor(kind, options.exec) : null);
    if (!rt) {
      set('stopped');
      return ok();
    }
    runtime = rt;
    await locateRoot();
    set('stopping');
    const stopped = await stopAll(rt);
    if (!stopped.ok) return fail(stopped.kind === 'error' ? stopped.message : 'stop failed');
    set('stopped');
    return ok();
  }

  return {
    status: () => status,
    start: () => serialise(() => guard(doStart)),
    stop: () => serialise(() => guard(doStop)),

    syncWithForge(forge) {
      // The forge reports every state change; a runner that is up, or one this runtime cannot run, is left alone.
      if (forge.state === 'running') {
        if (status.state !== 'running' && status.state !== 'starting' && status.state !== 'unsupported') void serialise(() => guard(doStart));
      }
      else if (forge.state === 'stopping' || forge.state === 'stopped' || forge.state === 'failed')
        if (status.state === 'running' || status.state === 'starting') void serialise(() => guard(doStop));
    },

    async row() {
      try {
        if (options.forgeStatus().state !== 'running') return { state: 'stopped' };
        const a = await admin();
        if (!a.ok) return { state: 'error', message: a.message };
        const listed = await a.api.listRunners();
        if (!listed.ok) return { state: 'error', message: listed.kind === 'error' ? listed.message : 'listing failed' };
        const runners = listed.value;
        if (runners.length === 0) return { state: 'unregistered' };
        // The queue is the stop confirm's second count; a forge that cannot list it is `null`, never a guess.
        const queuedRead = a.api.queuedJobs ? await a.api.queuedJobs() : null;
        const queued = queuedRead?.ok ? queuedRead.value : null;
        return { state: runners.some((r) => r.online) ? 'online' : 'offline', count: runners.length, runners, ...(queued === null ? {} : { queued }) };
      } catch (error) {
        return { state: 'error', message: error instanceof Error ? error.message : String(error) };
      }
    },

    async sandboxStatus() {
      const choice = await options.sandbox?.();
      const kind = options.forgeStatus().runtime?.selected;
      if (!choice?.enabled || !kind) return undefined;
      const guarantees = sandboxGuarantees(kind, choice.hardening);
      const notRunning = { state: 'not-running' as const, guarantees };
      if (!NEEDS_DOCKER_SOCKET.has(kind) || options.forgeStatus().state !== 'running' || status.state === 'starting') return notRunning;
      const rt = runtimeFor(kind, options.exec);
      const [runnerUp, executorUp, proxyUp] = await Promise.all(SANDBOX_CONTAINERS.map(async (n) => (await rt.state(n)) === 'running'));
      if (!runnerUp) return notRunning;
      await locateRoot();
      const { forgeUrl, caCertPath } = forgeAddress();
      const planned = sandboxPlan(choice, forgeUrl);
      const applied = executorUp === true && proxyUp === true && planned.ok && (await fingerprintApplied(planned.plan, caCertPath));
      return { state: applied ? 'applied' : 'pending', guarantees };
    },

    remove: (id) =>
      serialise(() =>
        guard(async () => {
          const a = await admin();
          if (!a.ok) return failure(a.message);
          const listed = await a.api.listRunners();
          const target = listed.ok ? listed.value.find((r) => r.id === id) : undefined;
          const deleted = await a.api.deleteRunner(id);
          if (!deleted.ok) return deleted;
          await locateRoot();
          // The local runner's registration is now void: stop its container and forget the file, so the
          // next start registers afresh instead of dialling the forge with a runner it no longer knows.
          if (target?.name === RUNNER_NAME) {
            // After an app restart this supervisor holds no runtime yet: take the forge's own.
            const kind = options.forgeStatus().runtime?.selected;
            const rt = runtime ?? (kind ? runtimeFor(kind, options.exec) : null);
            if (rt) await stopAll(rt);
            await removeFile(runnerRegistrationFile(root));
            set('stopped');
          } else if (target?.name.startsWith(SANDBOX_REPO_RUNNER_PREFIX)) {
            // A repo's own egress runner: stop it and forget its registration, so the next start registers it afresh.
            const id = target.name.slice(SANDBOX_REPO_RUNNER_PREFIX.length);
            if (/^[a-f0-9]{12}$/.test(id)) {
              const kind = options.forgeStatus().runtime?.selected;
              const rt = runtime ?? (kind ? runtimeFor(kind, options.exec) : null);
              if (rt && (await rt.state(target.name)) !== 'absent') await rt.stop(target.name);
              await removeFile(runnerRegistrationFile(sandboxRepoRunnerRoot(root, { id })));
            }
          }
          log('forge-host: runner removed');
          return ok();
        }),
      ),

    runs: async (owner, repo) => {
      const a = await admin();
      if (!a.ok) return failure(a.message);
      const listed = await a.api.recentRuns(owner, repo);
      // Theme E: what a run carries (its name is a commit subject or a workflow's own text) passes redactRecord
      // before it reaches Studio, the same as every log line here.
      return listed.ok ? { ok: true, value: listed.value.map((run) => redactRecord(run)) } : listed;
    },

    downloadArtifacts: async (owner, repo, runId) => {
      try {
        const read = await options.vault.read('forge-accounts', forgeAccountKey(port));
        if (!read.ok) return failure(read.kind === 'absent' ? 'The forge has no admin token yet.' : `The vault is ${read.kind}.`);
        const local = options.localEndpoint?.() ?? null;
        const artifactsRoot = options.resolveArtifactsRoot ? await options.resolveArtifactsRoot() : join(storageDefaultRoot(), 'artifacts');
        const http = options.artifactHttp ?? local?.fetch;
        const result = await downloadRunArtifacts(
          { owner, repo, runId, artifactsRoot },
          {
            baseUrl: local?.baseUrl ?? forgeBase,
            token: read.value,
            ...(http ? { http } : {}),
            quarantine: options.artifactQuarantine ?? artifactQuarantineDeps(options.exec),
          },
        );
        log(`forge-host: run ${runId} artefacts: ${result.ok ? `${result.value.manifest.files.length} quarantined` : result.kind === 'error' ? result.message : 'failed'}`);
        return result;
      } catch (error) {
        return failure(error instanceof Error ? error.message : String(error));
      }
    },
  };
}
