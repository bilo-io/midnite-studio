import { join } from 'node:path';

/**
 * Isolation without containers (Phase 119 Theme L.2). A host job runs directly on macOS, so what keeps it away from
 * the Mac's owner is the operating system's user separation, not a container:
 *
 *  - a dedicated, hidden, NON-ADMIN account (`midnite-ci`) with its own group. Not `staff`: a home folder in
 *    `/Users` is `drwxr-x---` owned by its user and group `staff`, so a `staff` member can read the owner's home.
 *    The account has no password (`*`), no login shell (`/usr/bin/false`) and never a GUI session, so it never has
 *    a login keychain to unlock;
 *  - a home that is root-owned and read-only to the account, so nothing it writes there survives;
 *  - a fresh `HOME`, `TMPDIR` and workdir per job under {@link HostRunnerLayout.jobsRoot}, deleted after the job;
 *  - no access to the owner's files, which holds only while the owner's home grants nothing to "others" and no
 *    external volume ignores ownership ({@link hostIsolationFindings} checks both).
 *
 * Every privileged step here is a COMMAND the dashboard and docs show to an administrator; nothing in this app
 * runs them. They are built as pure strings so they can be read, tested and copied.
 */

export const HOST_RUNNER_ACCOUNT = 'midnite-ci';
export const HOST_RUNNER_REAL_NAME = 'Midnite CI';
/** macOS keeps 0–499 for accounts that do not appear at the login window; 400–499 is clear of Apple's own. */
export const HOST_RUNNER_ID_RANGE = { min: 400, max: 499 } as const;
/** The launchd job that supervises host jobs. A LaunchDaemon (root, no GUI session), never a LaunchAgent. */
export const HOST_RUNNER_DAEMON_LABEL = 'io.bilo.midnite-git.host-runner';

export type HostRunnerLayout = {
  /** Root-owned: the supervisor script, its status files and the shared read-only toolchain. */
  installRoot: string;
  supervisorScript: string;
  statusDir: string;
  toolchainRoot: string;
  /** The account's home: root-owned 0755, so the account can read but never write it. */
  accountHome: string;
  /** Root-owned 0711: per-job folders are created here, owned by the account, and deleted after each job. */
  jobsRoot: string;
  logFile: string;
  plistPath: string;
  /**
   * Owned by the Mac's owner, 0700, inside the root-owned install root: the app drops one ticket per approved job
   * here and the supervisor (root) reads it. Not under the storage root: an external volume would put it behind
   * the Removable Volumes privacy prompt, and the account must never reach it.
   */
  dispatchDir: string;
  /** Owned by the Mac's owner: where the app writes the generated files an administrator installs. */
  stagingDir: string;
};

/** `gitRoot` is Midnite Git's storage root (`~/Midnite/Git` unless Theme J moved it). */
/** Root-owned; not under the storage root, which Theme J can move to a volume that comes and goes. */
export const HOST_RUNNER_INSTALL_ROOT = '/Library/Application Support/Midnite/host-runner';
export const HOST_RUNNER_DISPATCH_DIR = join(HOST_RUNNER_INSTALL_ROOT, 'dispatch');

export function hostRunnerLayout(gitRoot: string): HostRunnerLayout {
  const installRoot = HOST_RUNNER_INSTALL_ROOT;
  const accountHome = `/private/var/${HOST_RUNNER_ACCOUNT}`;
  return {
    installRoot,
    supervisorScript: join(installRoot, 'supervisor.sh'),
    statusDir: join(installRoot, 'status'),
    toolchainRoot: join(installRoot, 'toolchain'),
    accountHome,
    jobsRoot: join(accountHome, 'jobs'),
    logFile: '/Library/Logs/Midnite/host-runner.log',
    plistPath: `/Library/LaunchDaemons/${HOST_RUNNER_DAEMON_LABEL}.plist`,
    dispatchDir: HOST_RUNNER_DISPATCH_DIR,
    stagingDir: join(gitRoot, 'host-runner', 'staging'),
  };
}

/** POSIX single-quoting: safe for any string, including one with a quote in it. */
export const shq = (s: string): string => (/^[A-Za-z0-9_./:@=+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

/** `dscl . -list /Users UniqueID` (or `/Groups PrimaryGroupID`): `name   id` per line. Unreadable lines are skipped. */
export function parseDsclIds(text: string): Map<string, number> {
  const ids = new Map<string, number>();
  for (const line of text.split('\n')) {
    const m = /^(\S+)\s+(-?\d+)\s*$/.exec(line.trim());
    if (m) ids.set(m[1]!, Number(m[2]));
  }
  return ids;
}

/**
 * The id for the account and its group: the account's own when it already exists (a re-run), else the first id in
 * {@link HOST_RUNNER_ID_RANGE} free as both a uid and a gid, so the two match. `null` when the range is full.
 */
export function pickHostRunnerId(users: ReadonlyMap<string, number>, groups: ReadonlyMap<string, number>): number | null {
  const own = users.get(HOST_RUNNER_ACCOUNT);
  if (own !== undefined) return own;
  const used = new Set([...users.values(), ...groups.values()]);
  for (let id = HOST_RUNNER_ID_RANGE.min; id <= HOST_RUNNER_ID_RANGE.max; id++) if (!used.has(id)) return id;
  return null;
}

/** One step an administrator runs by hand. `admin`: it needs `sudo`; otherwise the Mac's owner runs it as themselves. */
export type HostAdminStep = { title: string; admin: boolean; commands: string[] };

/**
 * Creates the account with `dscl`, not `sysadminctl -addUser`: `sysadminctl` gives every new account `staff` as its
 * primary group and a home in `/Users`, which is exactly the access this account must not have.
 */
export function hostRunnerAccountSteps(id: number, layout: HostRunnerLayout): HostAdminStep[] {
  if (!Number.isInteger(id) || id < HOST_RUNNER_ID_RANGE.min || id > HOST_RUNNER_ID_RANGE.max) throw new Error(`Host runner id ${id} is outside ${HOST_RUNNER_ID_RANGE.min}–${HOST_RUNNER_ID_RANGE.max}.`);
  const u = `/Users/${HOST_RUNNER_ACCOUNT}`;
  const g = `/Groups/${HOST_RUNNER_ACCOUNT}`;
  const dscl = (...args: string[]): string => `sudo dscl . -create ${args.map(shq).join(' ')}`;
  return [
    {
      title: `Create the hidden, non-admin ${HOST_RUNNER_ACCOUNT} account and its own group (uid = gid = ${id})`,
      admin: true,
      commands: [
        dscl(g),
        dscl(g, 'PrimaryGroupID', String(id)),
        dscl(g, 'Password', '*'),
        dscl(u),
        dscl(u, 'UniqueID', String(id)),
        dscl(u, 'PrimaryGroupID', String(id)),
        dscl(u, 'UserShell', '/usr/bin/false'),
        dscl(u, 'NFSHomeDirectory', layout.accountHome),
        dscl(u, 'RealName', HOST_RUNNER_REAL_NAME),
        dscl(u, 'Password', '*'),
        dscl(u, 'IsHidden', '1'),
      ],
    },
    {
      title: 'Give it a home it cannot write, and the per-job folder root',
      admin: true,
      commands: [
        `sudo install -d -o root -g wheel -m 0755 ${shq(layout.accountHome)}`,
        `sudo install -d -o root -g wheel -m 0711 ${shq(layout.jobsRoot)}`,
        `sudo install -d -o root -g wheel -m 0755 ${shq(layout.installRoot)} ${shq(layout.statusDir)} ${shq(layout.toolchainRoot)}`,
        `sudo install -d -o root -g wheel -m 0755 /Library/Logs/Midnite`,
      ],
    },
    {
      title: 'Close your home folder to other accounts (as yourself, no sudo)',
      admin: false,
      commands: ['chmod o-rwx "$HOME"'],
    },
  ];
}

/** Facts about this Mac the app can read without privileges (`dscl . -read`, `id -Gn`, `stat`, `diskutil info`). */
export type HostIsolationFacts = {
  /** The account as the directory service reports it; `null` when it does not exist. */
  account: { uid: number; primaryGid: number; shell: string; groups: readonly string[] } | null;
  /** The owner's home folder mode bits (`stat -f %Lp ~`, octal as a number, e.g. 0o750). */
  ownerHomeMode: number;
  /** Mounted volumes with "Ignore ownership on this volume" on: every account reads and writes them. */
  volumesIgnoringOwnership: readonly string[];
};

export type HostIsolationFinding = { id: 'account' | 'not-admin' | 'own-group' | 'no-shell' | 'owner-home' | 'volumes'; ok: boolean; message: string };

/** What the dashboard shows under the host runner: each isolation premise, and whether this Mac meets it. */
export function hostIsolationFindings(facts: HostIsolationFacts): HostIsolationFinding[] {
  const a = facts.account;
  if (!a) return [{ id: 'account', ok: false, message: `The ${HOST_RUNNER_ACCOUNT} account does not exist yet: run the setup steps.` }];
  const out: HostIsolationFinding[] = [{ id: 'account', ok: true, message: `${HOST_RUNNER_ACCOUNT} exists (uid ${a.uid}).` }];
  const admin = a.groups.includes('admin') || a.groups.includes('wheel');
  out.push({ id: 'not-admin', ok: !admin, message: admin ? `${HOST_RUNNER_ACCOUNT} is an administrator: host jobs could take over this Mac. Remove it from admin.` : `${HOST_RUNNER_ACCOUNT} is not an administrator.` });
  const staff = a.primaryGid === 20 || a.groups.includes('staff');
  out.push({
    id: 'own-group',
    ok: !staff,
    message: staff ? `${HOST_RUNNER_ACCOUNT} is in staff, which can read your home folder. Give it its own group.` : `${HOST_RUNNER_ACCOUNT} has its own group, not staff.`,
  });
  const loginShell = a.shell !== '/usr/bin/false' && a.shell !== '/sbin/nologin';
  out.push({ id: 'no-shell', ok: !loginShell, message: loginShell ? `${HOST_RUNNER_ACCOUNT} has a login shell (${a.shell}); set it to /usr/bin/false.` : `${HOST_RUNNER_ACCOUNT} cannot log in.` });
  const others = facts.ownerHomeMode & 0o007;
  out.push({
    id: 'owner-home',
    ok: others === 0,
    message: others === 0 ? 'Your home folder grants nothing to other accounts.' : `Your home folder is open to other accounts (mode ${facts.ownerHomeMode.toString(8)}): run chmod o-rwx "$HOME".`,
  });
  const vols = facts.volumesIgnoringOwnership;
  out.push({
    id: 'volumes',
    ok: vols.length === 0,
    message: vols.length === 0 ? 'No mounted volume ignores ownership.' : `${vols.join(', ')} ignore${vols.length === 1 ? 's' : ''} ownership, so host jobs can read and write ${vols.length === 1 ? 'it' : 'them'}.`,
  });
  return out;
}

export type HostGuarantee = { id: string; status: 'enforced' | 'partial' | 'does-not-hold'; note: string };

/**
 * Theme E's container guarantees, restated for a host job. The dashboard and docs show this list as it is: a host
 * job is a process on this Mac, and most of what a container gives does not hold.
 */
export function hostRunnerGuarantees(): HostGuarantee[] {
  return [
    { id: 'separate-account', status: 'enforced', note: `jobs run as ${HOST_RUNNER_ACCOUNT}: non-admin, own group, no password, no login shell, no keychain` },
    { id: 'fresh-home', status: 'enforced', note: 'a new HOME, TMPDIR and workdir per job, deleted after it with every process the account left behind' },
    { id: 'trusted-only', status: 'enforced', note: 'only repositories an admin trusts, never a fork pull request or a non-collaborator' },
    { id: 'owner-files', status: 'partial', note: 'your files are closed to the account only while your home grants nothing to others and no volume ignores ownership' },
    { id: 'no-host-mounts', status: 'does-not-hold', note: 'a host job sees the whole filesystem any account can read (/Applications, /opt/homebrew, world-readable files)' },
    { id: 'egress', status: 'does-not-hold', note: 'no proxy and no allowlist: a host job has this Mac’s full network, including the LAN' },
    { id: 'caps', status: 'partial', note: 'wall clock, per-process CPU time and process count are capped; macOS has no per-job memory or core cap' },
    { id: 'kernel', status: 'does-not-hold', note: 'no VM boundary: a local privilege escalation in macOS reaches the whole Mac' },
  ];
}
