import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { failure, ok, type ForgeHostHostRunnerSetup, type ForgeHostHostRunnerStatus, type ForgeHostSettings, type GitOpResult } from '@midnite/studio-shared';

import type { ContainerExec } from '../container/exec-port';
import {
  HOST_RUNNER_ACCOUNT,
  hostIsolationFindings,
  hostRunnerAccountSteps,
  hostRunnerGuarantees,
  hostRunnerLayout,
  parseDsclIds,
  pickHostRunnerId,
  shq,
  type HostAdminStep,
  type HostIsolationFacts,
} from './host-runner-account';
import { hostCapsNormalize } from './host-runner-caps';
import type { HostDispatcher } from './host-runner-dispatch';
import { HOST_STAGED_PLIST, HOST_STAGED_SCRIPT, hostLaunchDaemonPlist, hostSupervisorInstallSteps, hostSupervisorScript } from './host-runner-supervisor';
import type { HostToolInventory } from './host-runner-toolchain';

/**
 * The host runner as the dashboard sees it (Phase 119 Theme L): its status section and the setup op. Everything
 * here runs as the Mac's owner and reads only: the directory service, `mount`, file modes, the supervisor's status
 * files. `setup` writes the generated files to the owner's staging folder and returns the steps an administrator
 * runs; it never runs `sudo`, creates an account or loads a daemon.
 */

export const DEFAULT_RUNNER_BIN = '/opt/homebrew/bin/forgejo-runner';

export type HostRunnerHostOptions = {
  exec: ContainerExec;
  /** Midnite Git's storage root now (the staging folder lives under it). */
  gitRoot: () => Promise<string>;
  /** The Mac owner's login name and home. */
  owner: string;
  ownerHome: string;
  settings: () => Promise<ForgeHostSettings>;
  dispatcher?: HostDispatcher | null;
  /** Where jobs go now (Theme L.6); this Mac when absent. */
  target?: () => NonNullable<ForgeHostHostRunnerStatus['target']>;
  runnerBin?: string;
  fileExists?: (path: string) => Promise<boolean>;
  /** How long gathered isolation facts are reused; 60 s. */
  factsTtlMs?: number;
  now?: () => number;
};

export type HostRunnerHost = {
  status(): Promise<ForgeHostHostRunnerStatus>;
  setup(): Promise<GitOpResult<ForgeHostHostRunnerSetup>>;
  /** What the shared toolchain holds now (Theme L.5's inventory). */
  inventory(): Promise<HostToolInventory>;
};

/** `dscl . -read /Users/<name> Key …` → `{ Key: value }` (single-line values only). */
export function parseDsclRead(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const m = /^([A-Za-z]+):\s+(.+)$/.exec(line.trim());
    if (m) out[m[1]!] = m[2]!.trim();
  }
  return out;
}

/** `mount` output → mount points with `noowners` ("Ignore ownership on this volume"). */
export function parseMountNoOwners(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    const m = / on (.+) \(([^)]*)\)\s*$/.exec(line);
    if (m && m[2]!.split(',').map((s) => s.trim()).includes('noowners')) out.push(m[1]!);
  }
  return out;
}

type StatusRow = ForgeHostHostRunnerStatus['recent'][number];

/** One supervisor status file, or null when it is not one. */
export function parseStatusFile(text: string): StatusRow | null {
  try {
    const v = JSON.parse(text) as Record<string, unknown>;
    if (typeof v['ticket'] !== 'string' || typeof v['result'] !== 'string' || typeof v['finishedAt'] !== 'string') return null;
    const exitCode = typeof v['exitCode'] === 'number' && Number.isInteger(v['exitCode']) ? v['exitCode'] : null;
    const seconds = typeof v['seconds'] === 'number' && v['seconds'] >= 0 ? v['seconds'] : 0;
    return { ticket: v['ticket'], result: v['result'], exitCode, seconds, finishedAt: v['finishedAt'] };
  } catch {
    return null;
  }
}

export function createHostRunnerHost(options: HostRunnerHostOptions): HostRunnerHost {
  const fileExists = options.fileExists ?? ((p: string) => stat(p).then(() => true, () => false));
  const runnerBin = options.runnerBin ?? DEFAULT_RUNNER_BIN;
  const ttl = options.factsTtlMs ?? 60_000;
  const now = options.now ?? Date.now;
  let cached: { at: number; facts: HostIsolationFacts } | null = null;

  const run = async (cmd: string, args: string[]): Promise<string | null> => {
    const r = await options.exec(cmd, args, { timeoutMs: 10_000 });
    return r.ok && r.exitCode === 0 ? r.stdout : null;
  };

  async function facts(): Promise<HostIsolationFacts> {
    if (cached && now() - cached.at < ttl) return cached.facts;
    const [read, groups, mode, mounts] = await Promise.all([
      run('/usr/bin/dscl', ['.', '-read', `/Users/${HOST_RUNNER_ACCOUNT}`, 'UniqueID', 'PrimaryGroupID', 'UserShell']),
      run('/usr/bin/id', ['-Gn', HOST_RUNNER_ACCOUNT]),
      run('/usr/bin/stat', ['-f', '%Lp', options.ownerHome]),
      run('/sbin/mount', []),
    ]);
    const d = read === null ? null : parseDsclRead(read);
    const uid = d ? Number(d['UniqueID']) : NaN;
    const f: HostIsolationFacts = {
      account:
        d && Number.isInteger(uid)
          ? { uid, primaryGid: Number(d['PrimaryGroupID']), shell: d['UserShell'] ?? '', groups: (groups ?? '').trim().split(/\s+/).filter(Boolean) }
          : null,
      // Unreadable reads as open, so the finding asks for the fix rather than passing silently.
      ownerHomeMode: mode !== null && /^[0-7]{3,4}$/.test(mode.trim()) ? parseInt(mode.trim(), 8) : 0o777,
      volumesIgnoringOwnership: mounts === null ? [] : parseMountNoOwners(mounts),
    };
    cached = { at: now(), facts: f };
    return f;
  }

  async function recent(statusDir: string): Promise<StatusRow[]> {
    const names = (await readdir(statusDir).catch(() => [] as string[])).filter((n) => n.endsWith('.json'));
    const rows = await Promise.all(names.map((n) => readFile(join(statusDir, n), 'utf8').then(parseStatusFile, () => null)));
    return rows.filter((r): r is StatusRow => r !== null).sort((a, b) => b.finishedAt.localeCompare(a.finishedAt)).slice(0, 10);
  }

  async function inventory(): Promise<HostToolInventory> {
    const layout = hostRunnerLayout(await options.gitRoot());
    const toolsDir = join(layout.toolchainRoot, 'proto', 'tools');
    const tools = await readdir(toolsDir).catch(() => [] as string[]);
    const proto: Record<string, string[]> = {};
    for (const t of tools) proto[t] = (await readdir(join(toolsDir, t)).catch(() => [] as string[])).filter((v) => /^\d/.test(v));
    const brew = await run('/opt/homebrew/bin/brew', ['list', '--formula', '-1']);
    const xcode = await run('/usr/bin/xcode-select', ['-p']);
    return { proto, brew: (brew ?? '').split('\n').map((s) => s.trim()).filter(Boolean), xcode: xcode !== null && xcode.includes('Xcode') };
  }

  return {
    async status() {
      const [settings, layout] = await Promise.all([options.settings(), options.gitRoot().then(hostRunnerLayout)]);
      const [installed, f, rows] = await Promise.all([fileExists(layout.supervisorScript), facts(), recent(layout.statusDir)]);
      return {
        installed,
        trustedRepos: [...(settings.hostRunner?.trustedRepos ?? [])],
        guarantees: hostRunnerGuarantees(),
        findings: hostIsolationFindings(f),
        refusals: options.dispatcher?.refusals() ?? [],
        recent: rows,
        toolchain: options.dispatcher?.toolFindings() ?? [],
        target: options.target?.() ?? { kind: 'local' },
      };
    },

    async setup() {
      try {
        const [users, groups, settings, gitRoot] = await Promise.all([
          run('/usr/bin/dscl', ['.', '-list', '/Users', 'UniqueID']),
          run('/usr/bin/dscl', ['.', '-list', '/Groups', 'PrimaryGroupID']),
          options.settings(),
          options.gitRoot(),
        ]);
        if (users === null || groups === null) return failure('Could not read this Mac’s accounts (dscl).');
        const id = pickHostRunnerId(parseDsclIds(users), parseDsclIds(groups));
        if (id === null) return failure('No free account id in 400–499 for the host runner account.');
        const layout = hostRunnerLayout(gitRoot);
        const caps = hostCapsNormalize({ ...(settings.hostRunner?.timeoutMinutes ? { timeoutMinutes: settings.hostRunner.timeoutMinutes } : {}) });
        const script = hostSupervisorScript({ layout, accountId: id, runnerBin, caps });
        const plist = hostLaunchDaemonPlist(layout);
        await mkdir(layout.stagingDir, { recursive: true, mode: 0o700 });
        const staged = [join(layout.stagingDir, HOST_STAGED_SCRIPT), join(layout.stagingDir, HOST_STAGED_PLIST)];
        await writeFile(staged[0]!, script, { mode: 0o644 });
        await writeFile(staged[1]!, plist, { mode: 0o644 });
        const [binary, install] = hostSupervisorInstallSteps(layout, options.owner) as [HostAdminStep, HostAdminStep];
        const proto = join(layout.toolchainRoot, 'proto');
        const toolchain: HostAdminStep = {
          title: 'Give the account a read-only toolchain (proto from Homebrew, installed root-owned)',
          admin: true,
          commands: [
            'brew install proto',
            `sudo env PROTO_HOME=${shq(proto)} /opt/homebrew/bin/proto install node lts`,
            `sudo env PROTO_HOME=${shq(proto)} /opt/homebrew/bin/proto install pnpm latest`,
            `for v in $(ls ${shq(join(proto, 'tools', 'node'))}); do sudo mkdir -p ${shq(join(layout.toolchainRoot, 'hostedtoolcache', 'node'))}/"$v" && sudo ln -sfn ${shq(join(proto, 'tools', 'node'))}/"$v" ${shq(join(layout.toolchainRoot, 'hostedtoolcache', 'node'))}/"$v"/arm64 && sudo touch ${shq(join(layout.toolchainRoot, 'hostedtoolcache', 'node'))}/"$v"/arm64.complete; done`,
          ],
        };
        return ok({ staged, steps: [binary, ...hostRunnerAccountSteps(id, layout), toolchain, install] });
      } catch (error) {
        return failure(error instanceof Error ? error.message : String(error));
      }
    },

    inventory,
  };
}
