import { join } from 'node:path';

import { parseRemoteUrl } from '@midnite/studio-git-engine';
import { activeAccountFor, adapterFor, githubWhoami } from '@midnite/studio-feature-forge/main';
import {
  adoptLegacyMirrorConfig,
  createMirrorHost,
  createSharedMirrorHost,
  sharedMirrorFiles,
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

/** What Studio's main drives: start after boot settles, stop on quit; plus the files the `forgeHost` channel reads. */
export type StudioMirrorHost = {
  start: () => Promise<void>;
  stop: () => void;
  reschedule: () => Promise<void>;
  configFile: string;
  lockFile: string;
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
export function createStudioMirrorHost(userData: string, runtimeDirectory: string): StudioMirrorHost {
  const { configFile, lockFile } = sharedMirrorFiles(runtimeDirectory);
  const warn = (message: string) => defaultLogger.warn(`[mirror] ${message}`);
  const host = createMirrorHost({ configFile, warn, resolve: (repo) => resolveMirrorForge(repo) });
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
  };
}
