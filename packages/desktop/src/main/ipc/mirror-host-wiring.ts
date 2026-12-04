import { join } from 'node:path';

import { parseRemoteUrl } from '@midnite/studio-git-engine';
import { activeAccountFor, adapterFor, githubWhoami } from '@midnite/studio-feature-forge/main';
import {
  adoptLegacyMirrorConfig,
  createDrillHost,
  createMirrorHost,
  createSharedMirrorHost,
  sharedMirrorFiles,
  type DrillHost,
  type FailoverTarget,
  type MirrorConfigRepo,
  type ResolvedMirrorForge,
} from '@midnite/studio-feature-forge-host/main';

import { defaultLogger } from '../log';

/** Let the window and the first poll settle before the first mirror run starts cloning. */
export const MIRROR_START_DELAY_MS = 60_000;

/** The forge feature's lookups, injectable so the composition rules are testable without a vault or `gh`. */
export type MirrorForgePorts = {
  parse: typeof parseRemoteUrl;
  activeAccountFor: typeof activeAccountFor;
  adapterFor: typeof adapterFor;
  githubWhoami: typeof githubWhoami;
};

const realPorts: MirrorForgePorts = { parse: parseRemoteUrl, activeAccountFor, adapterFor, githubWhoami };

/**
 * `null` mirrors the refs only. Beyond GitHub (where `gh` is the credential) a forge with no active
 * account for its host has nothing to authenticate with: its adapter would answer every listing with an
 * error and the repo would read `degraded` on every run, so it is refs only instead.
 */
/** `null` also covers a gh-delegated GitHub whose `gh` identity cannot be read. */
export async function resolveMirrorForge(repo: MirrorConfigRepo, ports: MirrorForgePorts = realPorts): Promise<ResolvedMirrorForge | null> {
  const forge = ports.parse(repo.url);
  if (!forge) return null;
  const account = await ports.activeAccountFor(forge);
  if (account === null && forge.kind !== 'github') return null;
  const adapter = ports.adapterFor(forge, account);
  if (!adapter) return null;
  // Record who the adapter really acts as: the account's login, or for a `gh`-delegated GitHub the
  // identity `gh` is signed in as (the same lookup the workflow gate uses), never a placeholder.
  const login = account ? account.login : (await ports.githubWhoami(forge.host))?.login;
  if (!login) return null; // `gh` is not signed in: the adapter could not read anything, so refs only
  return { forge, adapter, account: login };
}

/**
 * The forge adapter a metadata replay (Phase 119 Theme G) writes through: the active account for the target's
 * host. Unlike a mirror run there is no `gh` fallback to guess at for a non-GitHub host, and a host with no
 * account has nothing to authenticate with, so it is `null` and the dashboard says to add the account first.
 */
export async function resolveFailoverTarget(url: string, ports: MirrorForgePorts = realPorts): Promise<FailoverTarget | null> {
  const forge = ports.parse(url);
  if (!forge) return null;
  const account = await ports.activeAccountFor(forge);
  if (account === null && forge.kind !== 'github') return null;
  const adapter = ports.adapterFor(forge, account);
  return adapter ? { forge, adapter } : null;
}

/** What Studio's main drives: start after boot settles, stop on quit; plus the files the `forgeHost` channel reads. */
export type StudioMirrorHost = {
  start: () => Promise<void>;
  stop: () => void;
  reschedule: () => Promise<void>;
  configFile: string;
  lockFile: string;
  /** The restore drill (Phase 119 Theme G): runs while Studio holds the mirror lease; the dashboard asks it directly. */
  drill: DrillHost;
  /** Resolves once this app's mirror run in flight has finished (Phase 119 Theme J.4's move waits for it). */
  idle: () => Promise<void>;
};

/** Test seams for the composition; Studio's main passes none, so the real forge feature and the user's home are used. */
export type StudioMirrorHostOptions = {
  ports?: MirrorForgePorts;
  /** The home the default mirror root, storage settings and drill settings resolve under. */
  home?: string;
};

/**
 * Studio's composition of the forge-host mirror scheduler (Phase 119 Themes A and C): the machine's one shared
 * `mirrors.json` under the runtime directory (Midnite Git reads the same file), and an adapter per configured
 * repo from the forge feature's registry, acting as the active account for that repo's host. `forge-host`
 * never imports `forge`, so this is the seam. A repo whose forge has no adapter or no account is still
 * mirrored (refs only). The scheduler runs only while Studio holds the mirror lease (`createSharedMirrorHost`),
 * so Studio and Midnite Git running side by side never both clone; Studio's old userData `mirrors.json` is
 * adopted into the shared one once.
 */
export function createStudioMirrorHost(userData: string, runtimeDirectory: string, options: StudioMirrorHostOptions = {}): StudioMirrorHost {
  const { configFile, lockFile } = sharedMirrorFiles(runtimeDirectory);
  const warn = (message: string) => defaultLogger.warn(`[mirror] ${message}`);
  const { ports = realPorts, home } = options;
  const drill = createDrillHost({ configFile, warn, home });
  const host = createMirrorHost({ configFile, warn, drill, home, resolve: (repo) => resolveMirrorForge(repo, ports) });
  const shared = createSharedMirrorHost({ host, configFile, lockFile, owner: 'studio', warn });
  // The old per-app file is copied in at once, so the first picker read already shows it.
  const adopted = adoptLegacyMirrorConfig(configFile, join(userData, 'mirrors.json')).catch((e: unknown) =>
    warn(`mirrors.json adopt: ${e instanceof Error ? e.message : String(e)}`),
  );
  return {
    start: async () => {
      await adopted;
      await shared.start();
    },
    stop: shared.stop,
    reschedule: shared.reschedule,
    configFile,
    lockFile,
    drill,
    idle: host.idle,
  };
}
