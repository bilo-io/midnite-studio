import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';

import {
  appIssueFormUrl,
  DEFAULT_ISSUE_APP,
  redactPaths,
  REMEDIATION_ACTION_LABEL,
  REMEDIATION_PENDING,
  REMEDIATION_UNCONFIRMED,
  scanText,
  type ActionBlastRadius,
  type EvidenceItem,
  type FindingActionResult,
  type GitOpResult,
  type RemediationAction,
  type RemediationActionId,
  type RemediationUnavailable,
  type SecurityFinding,
  type SecurityFindingStatus,
} from '@midnite/studio-shared';

import { launchTarget, parseLaunchPlistJson } from './persistence-parse';
import {
  ancestorsOf,
  commMatches,
  GROUP_PS_ARGS,
  parseGroupPs,
  parsePidArgs,
  PS,
  type GroupPsRow,
} from './response/process-table';
import {
  describeFix,
  locatePackageTarget,
  packageFixArgv,
  packageFixBranch,
  runPackageFix,
  worktreeDirFor,
  type PackageFixAction,
} from './response/package-fix';
import type { QuarantineStore } from './response/quarantine';
import { createRunLog, runTitle, SILENT_LOG, type OpenRunOutput, type RunLog } from './response/run-log';
import { systemSettingsUrl } from './response/system-settings';
import {
  editSecretLine,
  MOVED_MARK,
  readSnapshot,
  REDACTED_MARK,
  replaceIfUnchanged,
  vaultEntryName,
} from './response/secret-line';
import {
  checkFileTarget,
  checkFileUnchanged,
  expandHome,
  formatMode,
  formatSize,
  recordedHash,
  STALE_SLACK_MS,
} from './response/target';
import type { SensorRunProcess } from './sensor-host';

/**
 * Response actions (Phase 120 Theme H): one handler per id in the closed `RemediationActionSchema` enum.
 *
 * Every action is planned against the machine as it is now — the target re-checked against what the finding
 * saw — and the plan is what the blast-radius confirm shows. `act` plans again from scratch before it runs,
 * so a preview is never a licence and a stale finding is refused with the reason recorded on its row.
 *
 * The renderer cannot name a target: an action runs only when it is one of the finding's own `remediation`
 * entries (or, for `restore-file`, when the quarantine holds a file for that finding at that path).
 */

export const LAUNCHCTL = '/bin/launchctl';
export const PLUTIL = '/usr/bin/plutil';
/** Ctrl+C as the bytes a pty reads — the interrupt Loops' Stop sends (`use-loop-session.ts`). */
export const INTERRUPT = '\x03';
const KILL_GRACE_MS = 2_000;
const LIST_CAP = 12;

export interface ResponseSession {
  sessionId: string;
  /** The pty's root pid. */
  pid: number;
  title: string;
}

export type RescanResult = { rules: string[]; errors: string[] } | { error: string };

export interface ResponseActionDeps {
  homeDir: string;
  uid: number;
  selfPid: number;
  /** `process.execPath`: the app's own Electron helpers and its terminal broker all run it. */
  selfExecPath: string;
  /** The app's bundle and userData (and, in a guest app, the host's): never a file target. Read per plan. */
  protectedPaths: () => readonly string[];
  /** Strings that mark a process as the suite's own in its command line (the broker's script, its socket dir). */
  protectedMarkers?: () => readonly string[];
  /** Other suite processes never to stop (the runtime host, seen from a guest app). */
  protectedPids?: () => readonly number[];
  runProcess: SensorRunProcess;
  quarantine: QuarantineStore;
  /** Re-scan one file without recording findings (the malware scanner's `check`). */
  rescan: (path: string) => Promise<RescanResult>;
  /** Live agent sessions; absent where the app has no terminals to reach. */
  sessions?: () => Promise<readonly ResponseSession[]>;
  /** Write the interrupt to a session's pty; false when it is not live. */
  interrupt?: (sessionId: string) => Promise<boolean>;
  /**
   * Clears a server from the MCP allowlist (Phase 121 Theme C): every repo when `repoId` is omitted. Resolves
   * to how many entries it cleared. Absent where the app keeps no allowlist.
   */
  revokeMcpServer?: (serverName: string, repoId?: string) => Promise<number>;
  /**
   * Opens an `x-apple.systempreferences:` URL (Phase 122 Theme D); resolves false when it could not. Absent where
   * the app has no shell to open it with: the action is then unavailable.
   */
  openSystemSettings?: (url: string) => Promise<boolean>;
  /** Puts a fix command on the clipboard (Guard Theme D's `copy-fix-command`); runs nothing. Absent: unavailable. */
  copyText?: (text: string) => Promise<boolean>;
  /**
   * The vault's `secrets` namespace, for `move-to-vault` (Guard Theme D). Absent, or not `available()` (no working
   * keychain, so a write would last only the session), and the action is unavailable: a secret is never taken out
   * of a file into a store that forgets it.
   */
  secretStore?: GuardSecretStore;
  /**
   * The embedded browser, for Guard Theme E's `open-tab`, `close-tab` and `forget-origin`. The composer wires it
   * (this feature imports no other). Absent, and the three are unavailable.
   */
  browser?: GuardBrowser;
  /** The app's userData; Guard's package fixes make their temporary worktrees beneath it. Absent: those two actions are unavailable. */
  userData?: string;
  /** The issue form's App dropdown value. */
  issueApp?: string;
  retentionDays: () => number;
  /**
   * Opens a read-only tab that shows a confirmed action as it runs. It only ever receives text. Null when it cannot
   * be shown: the action runs all the same and its result says so. Absent: the app has nowhere to show one.
   */
  openRunOutput?: OpenRunOutput;
  kill?: (pid: number, signal: NodeJS.Signals | 0) => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  killGraceMs?: number;
}

/** What Guard may ask of the embedded browser (Phase 122 Theme E). Each resolves false when it could not. */
export interface GuardBrowser {
  /** Opens `url` in a new browser tab, in the pane the user already has. */
  openTab(url: string): Promise<boolean>;
  /** Whether a tab of this id is open right now. */
  hasTab(tabId: string): boolean;
  /** Closes one tab. */
  closeTab(tabId: string): Promise<boolean>;
  /** Clears the browser's cookies and site storage for one origin, through the browser's own clear-data seam. */
  forgetOrigin(origin: string): Promise<boolean>;
}

/** Where `move-to-vault` puts a secret. The value goes in and never comes back out through this seam. */
export interface GuardSecretStore {
  /** Whether a write persists (a keychain is available). */
  available(): boolean;
  /** Whether an entry of this name exists already; a moved secret never overwrites one. */
  has(name: string): Promise<boolean>;
  /** Stores the value; resolves ok only once it is persisted and reads back equal. Never logs the value. */
  put(name: string, value: string): Promise<{ ok: true } | { ok: false; error: string }>;
  /** Removes an entry this action just wrote, when the file edit after it failed (the file still holds the value). */
  delete(name: string): Promise<void>;
}

/** `log` is told each step as it starts; it can neither fail nor change the run. */
type Run = (log: RunLog) => Promise<
  | { ok: true; detail: string; status?: { status: SecurityFindingStatus; resolvedBy?: string }; issueUrl?: string }
  | { ok: false; error: string }
>;

type Plan =
  /** `identity`: the exact targets behind the radius (every pid, the full hash), folded into its digest. */
  | { kind: 'ready'; radius: ActionBlastRadius; identity?: string; run: Run }
  | { kind: 'refused'; error: string }
  | { kind: 'unavailable'; unavailable: RemediationUnavailable };

export interface ResponseActions {
  /** The clock outcomes are stamped with. */
  now(): number;
  /** The actions this app cannot run, with why: Phase 121's pair always, plus any seam the composer left out. */
  unavailable(): Record<string, RemediationUnavailable>;
  plan(finding: SecurityFinding, action: RemediationAction): Promise<Plan>;
  /** Starts the live log of a confirmed run. `shown` is false when a tab was wanted and none could be opened. */
  watch(finding: SecurityFinding, action: RemediationAction): { log: RunLog; shown: boolean };
}

const resolvedBy = (id: RemediationActionId) => ({ status: 'resolved' as const, resolvedBy: `action:${id}` });

function capped(lines: string[]): string[] {
  return lines.length <= LIST_CAP ? lines : [...lines.slice(0, LIST_CAP), `…and ${lines.length - LIST_CAP} more`];
}

/** Two actions are the same when every argument but the free-text description agrees. */
export function sameAction(a: RemediationAction, b: RemediationAction): boolean {
  const strip = ({ description: _d, ...rest }: RemediationAction): Record<string, unknown> => rest;
  const left = strip(a);
  const right = strip(b);
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every((key) => left[key] === right[key]);
}

/** Whether `action` is one the finding offers (or a restore of its own quarantined file). */
function offered(finding: SecurityFinding, action: RemediationAction): boolean {
  return (
    action.id === 'mute' ||
    (action.id === 'restore-file' ? action.findingId === finding.id : finding.remediation.some((r) => sameAction(r, action)))
  );
}

/** The live tab's name: the action, and the package when it is about one. */
function watchTitle(action: RemediationAction): string {
  if (action.id === 'update-package') return runTitle(`Update ${action.name} to ${action.to}`);
  if (action.id === 'remove-package') return runTitle(`Remove ${action.name}`);
  return REMEDIATION_ACTION_LABEL[action.id];
}

/** The malware rule a `malware:` finding is about (`malware:[clamav:]<rule>:<path>`), which a restore's re-scan may match. */
export function findingRules(finding: SecurityFinding): string[] {
  const m = /^malware:(?:clamav:)?([^:]+):/.exec(finding.fingerprint);
  return finding.category === 'malware' && m ? [m[1]!] : [];
}

/** What the user confirmed: the radius as shown plus the exact targets behind it. */
export function radiusDigest(radius: ActionBlastRadius, identity = ''): string {
  const { digest: _digest, ...shown } = radius;
  return createHash('sha256').update(JSON.stringify({ shown, identity })).digest('hex');
}

function confirmFlag(id: RemediationActionId): boolean {
  return !REMEDIATION_UNCONFIRMED.has(id);
}

function radius(
  id: RemediationActionId,
  fields: Omit<ActionBlastRadius, 'actionId' | 'confirm' | 'dies' | 'moves' | 'pauses' | 'warnings'> &
    Partial<Pick<ActionBlastRadius, 'dies' | 'moves' | 'pauses' | 'warnings'>>,
): ActionBlastRadius {
  return {
    actionId: id,
    confirm: confirmFlag(id),
    dies: [],
    moves: [],
    pauses: [],
    warnings: [],
    ...fields,
  };
}

/** The issue body: what the finding says, with the home folder folded and secrets blanked. Evidence by kind only. */
export function issueDraft(finding: SecurityFinding, action: Extract<RemediationAction, { id: 'report-issue' }>, home: string, app: string): string {
  const evidence = finding.evidence
    .flatMap((item: EvidenceItem) => {
      switch (item.kind) {
        case 'host':
          return [`- host ${item.host}${item.port !== undefined ? `:${item.port}` : ''}`];
        case 'pid':
          return [`- process ${item.command ?? item.pid}`];
        case 'path':
          return [`- path ${item.path}`];
        default:
          return [];
      }
    })
    .slice(0, 10);
  const description = [
    `Guardian raised a ${finding.severity} ${finding.category} finding: ${finding.title}`,
    '',
    action.body ?? finding.detail,
    ...(evidence.length > 0 ? ['', 'Evidence:', ...evidence] : []),
  ].join('\n');
  return appIssueFormUrl({
    kind: 'bug',
    title: redactPaths(action.title, home),
    description: redactPaths(description, home),
    diagnostics: '',
    app,
  });
}

export function createResponseActions(deps: ResponseActionDeps): ResponseActions {
  const now = deps.now ?? Date.now;
  const kill = deps.kill ?? ((pid: number, signal: NodeJS.Signals | 0) => void process.kill(pid, signal));
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const home = deps.homeDir;
  const reach = () => ({ homeDir: home, uid: deps.uid, protectedPaths: deps.protectedPaths() });

  const alive = (pid: number): boolean => {
    try {
      kill(pid, 0);
      return true;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'EPERM';
    }
  };

  const psTable = async (): Promise<GroupPsRow[] | null> => {
    const result = await deps.runProcess(PS, GROUP_PS_ARGS, { timeoutMs: 10_000 });
    return result.ok && result.exitCode === 0 ? parseGroupPs(result.stdout) : null;
  };

  const unavailable = (): Record<string, RemediationUnavailable> => {
    const out: Record<string, RemediationUnavailable> = { ...REMEDIATION_PENDING };
    if (!deps.sessions || !deps.interrupt) {
      out['pause-session'] = { reason: 'This app has no terminal sessions it can reach, so it cannot pause one.' };
    }
    if (!deps.userData) {
      const reason = 'This app has nowhere to make the fix’s temporary worktree, so it cannot change packages.';
      out['update-package'] = { reason };
      out['remove-package'] = { reason };
    }
    if (!deps.revokeMcpServer) {
      out['revoke-mcp-server'] = { reason: 'This app keeps no MCP allowlist, so there is nothing to revoke from.' };
    }
    if (!deps.openSystemSettings) {
      out['open-system-settings'] = { reason: 'Open System Settings yourself; the pane is named in the finding.' };
    }
    if (!deps.copyText) {
      out['copy-fix-command'] = { reason: 'Copy the command from the finding’s evidence and run it yourself.' };
    }
    if (!deps.browser) {
      out['open-tab'] = { reason: 'Open the site from the Browser yourself; this app has no embedded browser Guard can reach.' };
      out['close-tab'] = { reason: 'Close the tab in the Browser yourself; this app has no embedded browser Guard can reach.' };
      out['forget-origin'] = { reason: 'Clear the site data in the Browser yourself; this app has no embedded browser Guard can reach.' };
    }
    if (!deps.secretStore?.available()) {
      out['move-to-vault'] = {
        reason: 'The vault cannot keep the secret on this Mac (no keychain, or the vault is not set up), so it stays in the file. Redact the line and store the value somewhere safe yourself.',
      };
    }
    return out;
  };

  // --- pause-session -----------------------------------------------------------------------------------
  const pauseSession = async (action: Extract<RemediationAction, { id: 'pause-session' }>): Promise<Plan> => {
    const sessions = deps.sessions;
    const interrupt = deps.interrupt;
    if (!sessions || !interrupt) return { kind: 'unavailable', unavailable: unavailable()['pause-session']! };
    const session = (await sessions()).find((s) => s.sessionId === action.sessionId);
    if (!session) return { kind: 'refused', error: 'That agent session is no longer live; there is nothing to pause.' };
    return {
      kind: 'ready',
      radius: radius('pause-session', {
        title: 'Pause the agent session?',
        confirmLabel: 'Send Ctrl+C',
        summary:
          'Sends Ctrl+C to the session’s terminal: the agent stops its current turn and waits for you. The session stays open and nothing is killed.',
        pauses: [`${session.title} (pid ${session.pid})`],
      }),
      run: async (log) => {
        log.step(`Sending Ctrl+C to the terminal of ${session.title} (pid ${session.pid}).`);
        return (await interrupt(session.sessionId))
          ? { ok: true, detail: `Interrupted ${session.title}.` }
          : { ok: false, error: 'The session’s terminal could not be reached; it may have just ended.' };
      },
    };
  };

  // --- kill-process-group ------------------------------------------------------------------------------
  const killGroup = async (finding: SecurityFinding, action: Extract<RemediationAction, { id: 'kill-process-group' }>): Promise<Plan> => {
    const recorded = finding.evidence.find((e): e is Extract<EvidenceItem, { kind: 'pid' }> => e.kind === 'pid' && e.pid === action.pid);
    if (!recorded) {
      return { kind: 'refused', error: `The finding does not record pid ${action.pid}; Guardian will not stop a process it cannot verify.` };
    }
    const table = await psTable();
    if (!table) return { kind: 'refused', error: 'The process table could not be read.' };
    const target = table.find((r) => r.pid === action.pid);
    if (!target) return { kind: 'refused', error: `Process ${action.pid} has already exited.` };
    if (target.uid !== deps.uid) {
      return { kind: 'refused', error: `Process ${action.pid} belongs to another user; it is outside what Guardian may stop.` };
    }
    if (recorded.command && !commMatches(target.comm, expandHome(recorded.command, home))) {
      return {
        kind: 'refused',
        error: `pid ${action.pid} now runs ${target.comm}, not ${recorded.command}; the process the finding saw is gone.`,
      };
    }
    const startedAt = now() - target.elapsedSeconds * 1000;
    if (startedAt > finding.lastSeen + STALE_SLACK_MS) {
      return {
        kind: 'refused',
        error: `pid ${action.pid} belongs to a process that started after the finding; it is not the one the finding saw.`,
      };
    }
    const pgid = target.pgid;
    if (pgid <= 1) return { kind: 'refused', error: `Process ${action.pid} is in a system process group.` };
    const members = table.filter((r) => r.pgid === pgid);
    const own = ancestorsOf(table, deps.selfPid);
    for (const pid of deps.protectedPids?.() ?? []) own.add(pid);
    const markers = (deps.protectedMarkers?.() ?? []).filter((m) => m.length > 0);
    let args = new Map<number, string>();
    if (markers.length > 0) {
      const listed = await deps.runProcess(PS, ['-ww', '-o', 'pid=,args=', '-p', members.map((m) => m.pid).join(',')], { timeoutMs: 10_000 });
      if (!listed.ok) return { kind: 'refused', error: 'The process group’s command lines could not be read.' };
      args = parsePidArgs(listed.stdout);
    }
    for (const member of members) {
      const why =
        own.has(member.pid)
          ? 'Midnite itself'
          : member.comm === deps.selfExecPath
            ? 'part of Midnite (its helper or terminal broker)'
            : markers.some((m) => args.get(member.pid)?.includes(m))
              ? 'Midnite’s terminal broker'
              : member.uid !== deps.uid
                ? 'another user’s process'
                : null;
      if (why) {
        return { kind: 'refused', error: `Process group ${pgid} includes pid ${member.pid}, ${why}; Guardian will not stop it.` };
      }
    }
    const sessions = (await deps.sessions?.()) ?? [];
    const memberPids = new Set(members.map((m) => m.pid));
    const ending = sessions.filter((s) => memberPids.has(s.pid));
    const grace = deps.killGraceMs ?? KILL_GRACE_MS;
    return {
      kind: 'ready',
      radius: radius('kill-process-group', {
        title: `Stop process group ${pgid}?`,
        confirmLabel: members.length === 1 ? 'Stop 1 process' : `Stop ${members.length} processes`,
        summary: `Sends SIGTERM to every process in group ${pgid}, then SIGKILL to anything still running after ${grace / 1000} s.`,
        dies: [
          ...ending.map((s) => `agent session ${s.title} (pid ${s.pid}) ends with it`),
          ...capped(members.map((m) => `pid ${m.pid}  ${m.comm}`)),
        ],
      }),
      identity: members
        .map((m) => `${m.pid}:${m.comm}`)
        .sort()
        .join('\n'),
      run: async (log) => {
        const signal = (sig: NodeJS.Signals): void => {
          try {
            kill(-pgid, sig);
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
          }
        };
        try {
          log.step(`Sending SIGTERM to process group ${pgid}:\n${capped(members.map((m) => `pid ${m.pid}  ${m.comm}`)).join('\n')}`);
          signal('SIGTERM');
          log.step(`Waiting up to ${grace / 1000} s for ${members.length === 1 ? 'it' : 'them'} to exit.`);
          const deadline = now() + grace;
          while (members.some((m) => alive(m.pid)) && now() < deadline) await sleep(100);
          if (members.some((m) => alive(m.pid))) {
            log.step(`${members.filter((m) => alive(m.pid)).length} still running. Sending SIGKILL to the group.`);
            signal('SIGKILL');
            await sleep(100);
          }
        } catch (error) {
          return { ok: false, error: `Could not signal group ${pgid}: ${error instanceof Error ? error.message : String(error)}` };
        }
        const left = members.filter((m) => alive(m.pid));
        return left.length === 0
          ? { ok: true, detail: `Stopped ${members.length} process${members.length === 1 ? '' : 'es'} in group ${pgid}.`, status: resolvedBy('kill-process-group') }
          : { ok: false, error: `${left.length} process${left.length === 1 ? '' : 'es'} in group ${pgid} survived SIGKILL.` };
      },
    };
  };

  // --- bootout-launch-item -----------------------------------------------------------------------------
  const bootout = async (finding: SecurityFinding, action: Extract<RemediationAction, { id: 'bootout-launch-item' }>): Promise<Plan> => {
    const domain = `gui/${deps.uid}`;
    if (action.domain !== domain) {
      return {
        kind: 'refused',
        error: `This item is in the ${action.domain} domain, which needs administrator rights; Guardian does not escalate. Unload it yourself with sudo launchctl bootout.`,
      };
    }
    const path = expandHome(action.path, home);
    if (!path.startsWith(`${home}/Library/LaunchAgents/`) || !path.endsWith('.plist')) {
      return { kind: 'refused', error: `${path} is not a launch agent in your LaunchAgents folder.` };
    }
    const target = await checkFileTarget(path, reach());
    if (!target.ok) return { kind: 'refused', error: target.error };
    const same = await checkFileUnchanged(finding, target, home);
    if (!same.ok) return { kind: 'refused', error: same.error };
    const converted = await deps.runProcess(PLUTIL, ['-convert', 'json', '-o', '-', path], { timeoutMs: 5_000 });
    const item = converted.ok && converted.exitCode === 0 ? parseLaunchPlistJson(converted.stdout) : null;
    if (!item) return { kind: 'refused', error: `${path} could not be read as a property list.` };
    const label = item.label ?? path.slice(path.lastIndexOf('/') + 1, -'.plist'.length);
    const launches = launchTarget(item);
    // By its label when the plist names one, so launchd unloads the service that was hashed and shown rather
    // than whatever the file says by the time it re-reads it.
    const bootoutTarget = item.label ? [`${domain}/${item.label}`] : [domain, path];
    return {
      kind: 'ready',
      radius: radius('bootout-launch-item', {
        title: 'Unload the launch item?',
        confirmLabel: 'Unload',
        summary: `Runs launchctl bootout ${domain} on it: launchd stops the item and whatever it is running. The plist stays in ~/Library/LaunchAgents and loads again at your next login unless you remove it.`,
        dies: [`${label}${launches ? ` — runs ${launches}` : ''}`],
        moves: [],
      }),
      identity: `${same.sha256}\n${bootoutTarget.join(' ')}`,
      run: async (log) => {
        log.step(`Asking launchd to unload ${label}.`);
        const result = await log.runner(deps.runProcess)(LAUNCHCTL, ['bootout', ...bootoutTarget], { timeoutMs: 15_000 });
        if (!result.ok) return { ok: false, error: `launchctl bootout did not run: ${result.hint}` };
        if (result.exitCode !== 0) {
          return { ok: false, error: `launchctl bootout failed: ${(result.stderr || result.stdout).trim() || `exit ${result.exitCode}`}` };
        }
        return { ok: true, detail: `Unloaded ${label}.`, status: resolvedBy('bootout-launch-item') };
      },
    };
  };

  // --- quarantine-file ---------------------------------------------------------------------------------
  const quarantineFile = async (finding: SecurityFinding, action: Extract<RemediationAction, { id: 'quarantine-file' }>): Promise<Plan> => {
    const target = await checkFileTarget(action.path, reach());
    if (!target.ok) return { kind: 'refused', error: target.error };
    const same = await checkFileUnchanged(finding, target, home);
    if (!same.ok) return { kind: 'refused', error: same.error };
    if (target.stat.nlink > 1) {
      return {
        kind: 'refused',
        error: `${target.path} has ${target.stat.nlink - 1} other hard link${target.stat.nlink === 2 ? '' : 's'}; quarantining one name would leave the file reachable through the others.`,
      };
    }
    if ((await deps.quarantine.manifest(finding.id)).ok) {
      return { kind: 'refused', error: 'This finding already has a file in quarantine; restore it before quarantining another.' };
    }
    const running = ((await psTable()) ?? []).filter((r) => r.comm === target.path);
    const days = deps.retentionDays();
    return {
      kind: 'ready',
      radius: radius('quarantine-file', {
        title: 'Quarantine the file?',
        confirmLabel: 'Quarantine',
        summary: `Moves the file into Guardian’s quarantine at mode 0000, so nothing can read or run it. Restore puts it back after a re-scan; it is deleted after ${days} day${days === 1 ? '' : 's'}.`,
        moves: [`${target.path} (${formatSize(target.stat.size)}, ${formatMode(target.stat.mode)}, sha256 ${same.sha256.slice(0, 12)}…) to quarantine`],
        warnings: running.map((r) => `pid ${r.pid} is running this file; it keeps running until you stop it.`),
      }),
      identity: `${same.sha256}\n${target.stat.dev}:${target.stat.ino}`,
      run: async (log) => {
        const put = await deps.quarantine.put({
          note: log.step,
          finding,
          path: target.path,
          sha256: same.sha256,
          size: target.stat.size,
          mode: target.stat.mode,
          uid: target.stat.uid,
          allowRules: findingRules(finding),
        });
        return put.ok
          ? { ok: true, detail: `Quarantined ${target.path}.`, status: resolvedBy('quarantine-file') }
          : { ok: false, error: put.error };
      },
    };
  };

  // --- restore-file ------------------------------------------------------------------------------------
  const verdictOf = (scan: RescanResult, allow: readonly string[]): { ok: true; allowed: string[] } | { ok: false; error: string } => {
    if ('error' in scan) return { ok: false, error: `The re-scan could not run (${scan.error}); the file stays in quarantine.` };
    // An engine that failed scanned nothing: "no match" from it is not a clean verdict.
    if (scan.errors.length > 0) {
      return { ok: false, error: `The re-scan did not finish (${scan.errors.join('; ')}); the file stays in quarantine.` };
    }
    const blocked = scan.rules.filter((r) => !allow.includes(r));
    if (blocked.length > 0) return { ok: false, error: `The re-scan matched ${blocked.join(', ')}; the file stays in quarantine.` };
    return { ok: true, allowed: scan.rules };
  };

  const restoreFile = async (finding: SecurityFinding, action: Extract<RemediationAction, { id: 'restore-file' }>): Promise<Plan> => {
    if (action.findingId !== finding.id) return { kind: 'refused', error: 'That quarantined file belongs to another finding.' };
    const read = await deps.quarantine.manifest(finding.id);
    if (!read.ok) return { kind: 'refused', error: read.error };
    const m = read.manifest;
    if (expandHome(action.path, home) !== m.originalPath) return { kind: 'refused', error: 'The quarantine holds a different file for this finding.' };
    const peeked = await deps.quarantine.peek(finding.id, (dataPath) => deps.rescan(dataPath));
    if (!peeked.ok) return { kind: 'refused', error: peeked.error };
    const verdict = verdictOf(peeked.value, m.allowRules);
    if (!verdict.ok) return { kind: 'refused', error: verdict.error };
    return {
      kind: 'ready',
      radius: radius('restore-file', {
        title: 'Restore the file?',
        confirmLabel: 'Restore',
        summary: `Re-scans the quarantined copy once more, then moves it back with its mode (${formatMode(m.mode)}) and extended attributes. Nothing already at that path is replaced.`,
        moves: [`quarantine to ${m.originalPath} (${formatSize(m.size)})`],
        warnings: verdict.allowed.map(
          (rule) => `The re-scan still matches ${rule}, the rule this finding is about. Restore it only if you are sure that is a false positive.`,
        ),
      }),
      identity: m.sha256,
      run: async (log) => {
        const restored = await deps.quarantine.restore(finding.id, async (dataPath, manifest) => {
          const again = verdictOf(await deps.rescan(dataPath), manifest.allowRules);
          return again.ok ? { ok: true } : again;
        }, log.step);
        return restored.ok
          ? { ok: true, detail: `Restored ${m.originalPath}.`, status: { status: 'acknowledged' } }
          : { ok: false, error: restored.error };
      },
    };
  };

  // --- chmod-600 ---------------------------------------------------------------------------------------
  const chmod600 = async (finding: SecurityFinding, action: Extract<RemediationAction, { id: 'chmod-600' }>): Promise<Plan> => {
    const target = await checkFileTarget(action.path, reach());
    if (!target.ok) return { kind: 'refused', error: target.error };
    const same = await checkFileUnchanged(finding, target, home);
    if (!same.ok) return { kind: 'refused', error: same.error };
    if ((target.stat.mode & 0o777) === 0o600) return { kind: 'refused', error: `${target.path} is already 0600.` };
    return {
      kind: 'ready',
      radius: radius('chmod-600', {
        title: 'Restrict the file to you?',
        confirmLabel: 'Set mode 0600',
        summary: 'Sets the file’s mode to 0600: only you can read or write it, and nothing can run it.',
        moves: [`${target.path}: ${formatMode(target.stat.mode)} to 0600`],
      }),
      identity: `${same.sha256}\n${target.stat.dev}:${target.stat.ino}`,
      run: async (log) => {
        log.step(`Opening ${target.path} without following a link, and checking it is still the same file.`);
        // On the opened descriptor, without following a link, and only if it is still the same file.
        let handle;
        try {
          handle = await open(target.path, constants.O_RDONLY | constants.O_NOFOLLOW);
        } catch (error) {
          return { ok: false, error: `Could not open ${target.path}: ${error instanceof Error ? error.message : String(error)}` };
        }
        try {
          const stat = await handle.stat();
          if (stat.ino !== target.stat.ino || stat.dev !== target.stat.dev) return { ok: false, error: `${target.path} was replaced; nothing was changed.` };
          log.step(`Changing its mode from ${formatMode(target.stat.mode)} to 0600.`);
          await handle.chmod(0o600);
          return { ok: true, detail: `${target.path} is now 0600.`, status: resolvedBy('chmod-600') };
        } catch (error) {
          return { ok: false, error: `Could not change ${target.path}: ${error instanceof Error ? error.message : String(error)}` };
        } finally {
          await handle.close();
        }
      },
    };
  };

  // --- open-system-settings ----------------------------------------------------------------------------
  const openSettings = (action: Extract<RemediationAction, { id: 'open-system-settings' }>): Plan => {
    const open = deps.openSystemSettings;
    if (!open) return { kind: 'unavailable', unavailable: unavailable()['open-system-settings']! };
    const url = systemSettingsUrl(action.pane);
    if (!url) return { kind: 'refused', error: `“${action.pane}” is not a System Settings pane Guard can open.` };
    return {
      kind: 'ready',
      radius: radius('open-system-settings', {
        title: 'Open System Settings?',
        confirmLabel: 'Open System Settings',
        summary: `Opens System Settings at ${action.pane}. You flip the switch yourself; nothing changes until you do.`,
      }),
      run: async (log) => {
        log.step(`Asking macOS to open System Settings at ${action.pane}.`);
        return (await open(url).catch(() => false))
          ? { ok: true, detail: `Opened System Settings (${action.pane}).` }
          : { ok: false, error: 'System Settings could not be opened.' };
      },
    };
  };

  // --- copy-fix-command (Guard Theme D) ----------------------------------------------------------------
  const copyFix = (action: Extract<RemediationAction, { id: 'copy-fix-command' }>): Plan => {
    const copy = deps.copyText;
    if (!copy) return { kind: 'unavailable', unavailable: unavailable()['copy-fix-command']! };
    return {
      kind: 'ready',
      radius: radius('copy-fix-command', {
        title: 'Copy the fix command',
        confirmLabel: 'Copy',
        summary: 'Puts the command on the clipboard. Midnite runs nothing: you paste it into a terminal yourself.',
      }),
      run: async (log) => {
        log.step('Writing the command to the clipboard.');
        return (await copy(action.command).catch(() => false))
          ? { ok: true, detail: 'Copied. Run it in a terminal yourself.' }
          : { ok: false, error: 'The clipboard could not be written.' };
      },
    };
  };

  // --- open-tab / close-tab / forget-origin (Guard Theme E) --------------------------------------------
  /** `http(s)://host[:port]` and nothing more: the shape an origin must already have to be cleared. */
  const webOrigin = (raw: string): string | null => {
    try {
      const url = new URL(raw);
      return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === raw ? url.origin : null;
    } catch {
      return null;
    }
  };

  const openTab = (action: Extract<RemediationAction, { id: 'open-tab' }>): Plan => {
    const browser = deps.browser;
    if (!browser) return { kind: 'unavailable', unavailable: unavailable()['open-tab']! };
    let target: URL;
    try {
      target = new URL(action.url);
    } catch {
      return { kind: 'refused', error: 'That is not a URL the browser can open.' };
    }
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      return { kind: 'refused', error: `Only http and https sites open in the browser, not ${target.protocol}.` };
    }
    return {
      kind: 'ready',
      radius: radius('open-tab', {
        title: 'Open this site in the browser?',
        confirmLabel: 'Open tab',
        summary: `Opens ${target.origin} in a new browser tab so you can look at it. The finding says it may be unsafe: do not sign in, paste or run anything it asks for.`,
        warnings: target.protocol === 'http:' ? ['It is plain HTTP: anything sent to it crosses the network unencrypted.'] : [],
      }),
      run: async (log) => {
        log.step(`Asking the browser to open ${target.origin} in a new tab.`);
        return (await browser.openTab(target.href).catch(() => false))
          ? { ok: true, detail: `Opened ${target.origin} in a new tab.` }
          : { ok: false, error: 'The browser could not open the tab.' };
      },
    };
  };

  const closeTab = (action: Extract<RemediationAction, { id: 'close-tab' }>): Plan => {
    const browser = deps.browser;
    if (!browser) return { kind: 'unavailable', unavailable: unavailable()['close-tab']! };
    if (!browser.hasTab(action.tabId)) return { kind: 'refused', error: 'That tab is no longer open; there is nothing to close.' };
    return {
      kind: 'ready',
      radius: radius('close-tab', {
        title: 'Close this browser tab?',
        confirmLabel: 'Close tab',
        summary: 'Closes the tab the finding names. Anything unsaved on that page is lost; the site’s cookies and storage stay.',
        pauses: [`Browser tab ${action.tabId}`],
      }),
      identity: action.tabId,
      run: async (log) => {
        log.step('Checking the tab is still open, then closing it.');
        // A tab can close between the preview and the confirm.
        if (!browser.hasTab(action.tabId)) return { ok: false, error: 'That tab closed since the preview; nothing was changed.' };
        return (await browser.closeTab(action.tabId).catch(() => false))
          ? { ok: true, detail: 'Closed the tab.' }
          : { ok: false, error: 'The browser could not close the tab.' };
      },
    };
  };

  const forgetOrigin = (action: Extract<RemediationAction, { id: 'forget-origin' }>): Plan => {
    const browser = deps.browser;
    if (!browser) return { kind: 'unavailable', unavailable: unavailable()['forget-origin']! };
    const origin = webOrigin(action.origin);
    if (!origin) return { kind: 'refused', error: `“${action.origin}” is not a site origin (an http or https scheme, a host and at most a port).` };
    return {
      kind: 'ready',
      radius: radius('forget-origin', {
        title: 'Clear this site’s data?',
        confirmLabel: 'Clear site data',
        summary: `Clears the browser’s cookies, local storage and other site data for ${origin}. It cannot be undone.`,
        dies: [`Cookies and site storage for ${origin}`],
        warnings: ['You are signed out of the site everywhere in the browser. Open tabs on it stay open and are not reloaded.'],
      }),
      identity: origin,
      run: async (log) => {
        log.step(`Clearing cookies and site storage for ${origin}.`);
        return (await browser.forgetOrigin(origin).catch(() => false))
          ? { ok: true, detail: `Cleared the browser’s data for ${origin}.`, }
          : { ok: false, error: 'The browser could not clear that site’s data.' };
      },
    };
  };

  // --- redact-line / move-to-vault (Guard Theme D) -----------------------------------------------------
  const MAX_NAME_TRIES = 20;
  const secretLine = async (
    finding: SecurityFinding,
    action: Extract<RemediationAction, { id: 'redact-line' | 'move-to-vault' }>,
  ): Promise<Plan> => {
    const moving = action.id === 'move-to-vault';
    const store = deps.secretStore;
    if (moving && !store?.available()) return { kind: 'unavailable', unavailable: unavailable()['move-to-vault']! };
    if (action.line === undefined) return { kind: 'refused', error: 'The finding does not name a line, so nothing is edited.' };
    const target = await checkFileTarget(action.path, reach());
    if (!target.ok) return { kind: 'refused', error: target.error };
    if (recordedHash(finding, target.path, home) === null) {
      return { kind: 'refused', error: `The finding recorded no hash of ${target.path}, so Guard cannot tell it is unchanged; sweep again first.` };
    }
    const same = await checkFileUnchanged(finding, target, home);
    if (!same.ok) return { kind: 'refused', error: same.error };
    if (target.stat.nlink > 1) {
      return { kind: 'refused', error: `${target.path} has other hard links; rewriting one name would leave the secret under the others.` };
    }
    const snap = await readSnapshot(target.path);
    if (!snap || snap.sha256 !== same.sha256) {
      return { kind: 'refused', error: `${target.path} changed while it was being read, or is too large to edit; sweep again first.` };
    }
    const edit = editSecretLine(snap.bytes, action.line, moving ? MOVED_MARK : REDACTED_MARK);
    if (!edit) return { kind: 'refused', error: `Line ${action.line} of ${target.path} no longer holds a secret Guard recognises.` };
    if (moving && edit.secret === null) {
      return { kind: 'refused', error: `Line ${action.line} holds ${edit.patterns.length} secrets; redact the line instead and store each one yourself.` };
    }
    let name: string | null = null;
    if (moving) {
      const base = vaultEntryName(target.path, edit);
      for (let i = 1; i <= MAX_NAME_TRIES && name === null; i++) {
        const candidate = i === 1 ? base : `${base}.${i}`;
        if (!(await store!.has(candidate))) name = candidate;
      }
      if (name === null) return { kind: 'refused', error: `The vault already has entries named ${base}; nothing was moved.` };
    }
    const kinds = edit.patterns.join(', ');
    const mark = moving ? MOVED_MARK : REDACTED_MARK;
    return {
      kind: 'ready',
      radius: radius(action.id, moving
        ? {
            title: 'Move the secret into the vault?',
            confirmLabel: 'Move to vault',
            summary: `Stores the ${kinds} from line ${action.line} in the vault as “${name}”, then replaces it in the file with ${mark}. The file changes only after the vault holds the value; nothing else in the file changes.`,
            moves: [`the ${kinds} on line ${action.line} of ${target.path} into the vault as “${name}”`, `${target.path} line ${action.line}: the value becomes ${mark}`],
            warnings: [
              'Whatever reads the value from this file stops finding it there, and Midnite has no way to hand it back other than a vault export. Rotate the credential if something still needs it.',
            ],
          }
        : {
            title: `Redact line ${action.line}?`,
            confirmLabel: `Redact line ${action.line}`,
            summary: `Replaces the ${kinds} on line ${action.line} with ${mark}. Only that line changes, and the value is not kept anywhere, so rotate it if the file was ever shared.`,
            moves: [`${target.path} line ${action.line}: the value becomes ${mark}`],
            warnings: ['Whatever reads the value from this file stops finding it there.'],
          }),
      identity: `${snap.sha256}\n${snap.dev}:${snap.ino}\n${action.line}\n${name ?? ''}`,
      run: async (log) => {
        // Nothing below prints a value; this is for anything that ever might.
        if (edit.secret) log.hide(edit.secret);
        log.step(`Reading ${target.path} again to check it has not changed.`);
        // The plan was built from these exact bytes; refuse if the file moved on since (re-checked again just before the rename).
        const again = await readSnapshot(target.path);
        if (!again || again.sha256 !== snap.sha256 || again.ino !== snap.ino || again.dev !== snap.dev) {
          return { ok: false, error: `${target.path} changed since the preview; nothing was changed.` };
        }
        if (moving) {
          log.step(`Storing the ${kinds} in the vault as “${name}”. The value is not shown here.`);
          const put = await store!.put(name!, edit.secret!).catch((): { ok: false; error: string } => ({ ok: false, error: 'the write failed' }));
          if (!put.ok) return { ok: false, error: `The vault did not take the value (${put.error}); the file was not changed.` };
        }
        log.step(`Replacing the value on line ${action.line} with ${mark}. Nothing else in the file changes.`);
        const replaced = await replaceIfUnchanged(target.path, snap, edit.next);
        if (!replaced.ok) {
          if (!moving) return { ok: false, error: replaced.error };
          // The file still holds the value, so the entry just written is a copy: take it back out rather than leave one per retry.
          log.step('The file was not changed, so the vault entry is removed again.');
          const removed = await store!.delete(name!).then(() => true, () => false);
          return {
            ok: false,
            error: removed ? `${replaced.error} The vault entry was removed again.` : `${replaced.error} The value is in the vault as “${name}”, and the file still holds it.`,
          };
        }
        log.step('Checking the file for others of the same kind.');
        const left = scanText(edit.next.toString('utf8')).filter((f) => edit.patterns.includes(f.pattern)).length;
        const detail = moving ? `Moved the ${kinds} on line ${action.line} into the vault as “${name}”.` : `Redacted line ${action.line} of ${target.path}.`;
        return left === 0
          ? { ok: true, detail, status: resolvedBy(action.id) }
          : { ok: true, detail: `${detail} ${left} more line${left === 1 ? '' : 's'} in the file still hold one; the next sweep offers them.` };
      },
    };
  };

  // --- revoke-mcp-server -------------------------------------------------------------------------------
  const revokeMcp = (action: Extract<RemediationAction, { id: 'revoke-mcp-server' }>, finding: SecurityFinding): Plan => {
    const revoke = deps.revokeMcpServer;
    if (!revoke) return { kind: 'unavailable', unavailable: unavailable()['revoke-mcp-server']! };
    return {
      kind: 'ready',
      radius: radius('revoke-mcp-server', {
        title: 'Revoke this MCP server?',
        confirmLabel: 'Revoke',
        summary: `Removes “${action.serverName}” from the MCP allowlist. It asks for approval again before any Chats or Councils run uses it. The config files that define it are not touched.`,
      }),
      identity: `${action.serverName}\n${finding.repoId ?? ''}`,
      run: async (log) => {
        log.step(`Removing “${action.serverName}” from the MCP allowlist.`);
        const cleared = await revoke(action.serverName, finding.repoId);
        return {
          ok: true,
          detail: cleared > 0 ? `Revoked “${action.serverName}” (${cleared} allowlist entr${cleared === 1 ? 'y' : 'ies'} cleared).` : `“${action.serverName}” was not on the allowlist; nothing to clear.`,
          status: resolvedBy('revoke-mcp-server'),
        };
      },
    };
  };

  // --- update-package / remove-package (Phase 122 Theme G) ---------------------------------------------
  const packageFix = async (finding: SecurityFinding, action: PackageFixAction): Promise<Plan> => {
    const userData = deps.userData;
    if (!userData) return { kind: 'unavailable', unavailable: unavailable()[action.id]! };
    const target = await locatePackageTarget(finding, home);
    if (!target) return { kind: 'refused', error: 'The finding does not point at a lockfile Guard can drive (pnpm, npm, yarn or cargo).' };
    const argv = packageFixArgv(action, target.manager);
    if (!argv) return { kind: 'refused', error: `“${action.name}” is not a plain package name or version, so no command is built for it.` };
    const branch = packageFixBranch(action.id === 'update-package' ? 'update' : 'remove', action.name, action.id === 'update-package' ? action.to : undefined);
    const worktree = worktreeDirFor(userData, branch);
    const plan = describeFix(action, target, branch, worktree, argv);
    return {
      kind: 'ready',
      radius: radius(action.id, {
        title: plan.title,
        confirmLabel: action.id === 'update-package' ? 'Update on a branch' : 'Remove on a branch',
        summary: plan.summary,
        moves: plan.commands,
        warnings: plan.warnings,
      }),
      identity: `${target.dir}\n${plan.commands.join('\n')}`,
      run: async (log) => {
        const again = await locatePackageTarget(finding, home);
        if (!again || again.dir !== target.dir || again.manager !== target.manager) return { ok: false, error: 'The lockfile moved since the preview; nothing was changed.' };
        return runPackageFix({ action, target, argv, branch, worktree, runProcess: deps.runProcess, log });
      },
    };
  };

  return {
    now,
    unavailable,
    watch(finding, action) {
      if (!deps.openRunOutput) return { log: SILENT_LOG, shown: true };
      try {
        const output = deps.openRunOutput({ title: watchTitle(action), ...(finding.repoId ? { repoId: finding.repoId } : {}) });
        if (output) return { log: createRunLog(output), shown: true };
      } catch {
        // Falls through: watching is best effort.
      }
      return { log: SILENT_LOG, shown: false };
    },
    async plan(finding, action) {
      const pending = REMEDIATION_PENDING[action.id] ?? (action.id === 'revoke-mcp-server' ? unavailable()['revoke-mcp-server'] : undefined);
      if (pending) return { kind: 'unavailable', unavailable: pending };
      if (!offered(finding, action)) return { kind: 'refused', error: `“${action.id}” is not one of this finding’s actions.` };
      switch (action.id) {
        case 'mute':
          return {
            kind: 'ready',
            radius: radius('mute', { title: 'Mute', confirmLabel: 'Mute', summary: 'Hides this finding; a re-detection stays muted.' }),
            run: async () => ({ ok: true, detail: 'Muted.', status: { status: 'muted' } }),
          };
        case 'report-issue': {
          const url = issueDraft(finding, action, home, deps.issueApp ?? DEFAULT_ISSUE_APP);
          return {
            kind: 'ready',
            radius: radius('report-issue', {
              title: 'Report issue',
              confirmLabel: 'Open the issue form',
              summary: 'Opens a prefilled issue on GitHub in your browser. Nothing is sent until you submit it there.',
            }),
            run: async () => ({ ok: true, detail: 'Opened a prefilled issue.', issueUrl: url }),
          };
        }
        case 'pause-session':
          return pauseSession(action);
        case 'kill-process-group':
          return killGroup(finding, action);
        case 'bootout-launch-item':
          return bootout(finding, action);
        case 'quarantine-file':
          return quarantineFile(finding, action);
        case 'restore-file':
          return restoreFile(finding, action);
        case 'chmod-600':
          return chmod600(finding, action);
        case 'revoke-mcp-server':
          return revokeMcp(action, finding);
        case 'update-package':
        case 'remove-package':
          return packageFix(finding, action);
        case 'open-system-settings':
          return openSettings(action);
        case 'copy-fix-command':
          return copyFix(action);
        case 'move-to-vault':
        case 'redact-line':
          return secretLine(finding, action);
        case 'open-tab':
          return openTab(action);
        case 'close-tab':
          return closeTab(action);
        case 'forget-origin':
          return forgetOrigin(action);
        case 'pin-package':
        case 'rotate':
        case 'open-in-agents':
          // Unreachable while REMEDIATION_PENDING names it; kept so a new id cannot slip past the switch.
          return { kind: 'unavailable', unavailable: { reason: 'This action is not available yet.' } };
      }
    },
  };
}

/** The ledger as the action runner needs it. */
export interface ResponseLedger {
  get(id: string): Promise<SecurityFinding | null>;
  recordAction(
    id: string,
    result: FindingActionResult,
    change?: { status: SecurityFindingStatus; resolvedBy?: string },
  ): Promise<SecurityFinding | null>;
}

const failure = (message: string): { ok: false; kind: 'error'; message: string } => ({ ok: false, kind: 'error', message });

/** `securityFindingsActPreview`: the blast radius, never an action. Never throws. */
export async function previewAction(
  ledger: ResponseLedger,
  actions: ResponseActions,
  findingId: string,
  action: RemediationAction,
): Promise<GitOpResult<ActionBlastRadius>> {
  try {
    const finding = await ledger.get(findingId);
    if (!finding) return failure(`Finding '${findingId}' not found`);
    const plan = await actions.plan(finding, action);
    if (plan.kind === 'refused') return failure(plan.error);
    if (plan.kind === 'unavailable') {
      return {
        ok: true,
        value: radius(action.id, { title: 'Not available', confirmLabel: 'OK', summary: plan.unavailable.reason, unavailable: plan.unavailable }),
      };
    }
    return { ok: true, value: { ...plan.radius, digest: radiusDigest(plan.radius, plan.identity) } };
  } catch (error) {
    return failure(error instanceof Error ? error.message : String(error));
  }
}

export interface ActOutcome {
  actionId: RemediationActionId;
  finding?: SecurityFinding;
  unavailable?: RemediationUnavailable;
  issueUrl?: string;
  detail?: string;
}

/** The refusal recorded when the fresh plan is not the one the user confirmed. */
export const CHANGED_SINCE_CONFIRM =
  'What this action would affect changed since you confirmed it, so nothing was done. Review it again before acting.';

/**
 * `securityFindingsAct`: plan afresh, run, and append the outcome to the finding's row. A confirmed action runs
 * only when the fresh plan's digest is the one the user confirmed (`confirmed`); a different one is refused and
 * recorded, and a missing one is refused without a record (the caller skipped the confirm). A refusal (stale
 * target, outside reach) and a failure are both recorded with their error and leave the status alone; an
 * action that is not available records nothing, since nothing was attempted. Never throws.
 */
export async function runAction(
  ledger: ResponseLedger,
  actions: ResponseActions,
  findingId: string,
  action: RemediationAction,
  confirmed?: string,
): Promise<GitOpResult<ActOutcome>> {
  try {
    const finding = await ledger.get(findingId);
    if (!finding) return failure(`Finding '${findingId}' not found`);
    // Only a run the user confirmed is shown, from before the re-check, so a refusal is seen as well.
    if (confirmed === undefined || !confirmFlag(action.id) || !offered(finding, action)) {
      return await planAndRun(ledger, actions, finding, action, confirmed, SILENT_LOG);
    }
    const { log, shown } = actions.watch(finding, action);
    log.step(`${REMEDIATION_ACTION_LABEL[action.id]}: ${finding.title}`);
    log.step('Checking the target again before anything is changed.');
    const result = await planAndRun(ledger, actions, finding, action, confirmed, log);
    if (!result.ok) log.finish(false, 'message' in result ? result.message : 'That did not go through.');
    else if (result.value.unavailable) log.finish(false, result.value.unavailable.reason);
    else log.finish(true, result.value.detail ?? '');
    return shown ? result : withNote(result);
  } catch (error) {
    return failure(error instanceof Error ? error.message : String(error));
  }
}

/** Added to the outcome when the live terminal could not be opened. The ledger's record stays the action's own. */
export const RUN_NOT_SHOWN = 'The live terminal could not be opened, so this run was not shown.';

function withNote(result: GitOpResult<ActOutcome>): GitOpResult<ActOutcome> {
  const add = (text: string | undefined): string => (text ? `${text} ${RUN_NOT_SHOWN}` : RUN_NOT_SHOWN);
  if (!result.ok) return 'message' in result ? { ...result, message: add(result.message) } : result;
  return result.value.unavailable ? result : { ok: true, value: { ...result.value, detail: add(result.value.detail) } };
}

async function planAndRun(
  ledger: ResponseLedger,
  actions: ResponseActions,
  finding: SecurityFinding,
  action: RemediationAction,
  confirmed: string | undefined,
  log: RunLog,
): Promise<GitOpResult<ActOutcome>> {
  try {
    const now = (): number => actions.now();
    let plan: Plan;
    try {
      plan = await actions.plan(finding, action);
    } catch (error) {
      plan = { kind: 'refused', error: error instanceof Error ? error.message : String(error) };
    }
    if (plan.kind === 'unavailable') return { ok: true, value: { actionId: action.id, unavailable: plan.unavailable } };
    const notOurs = plan.kind === 'refused' && plan.error.endsWith('is not one of this finding’s actions.');
    if (notOurs) return failure((plan as { error: string }).error);
    if (plan.kind === 'ready' && plan.radius.confirm && confirmed === undefined) {
      return failure('This action runs only from its confirm dialog.');
    }
    let outcome: Awaited<ReturnType<Run>>;
    if (plan.kind === 'refused') outcome = { ok: false, error: plan.error };
    else if (plan.radius.confirm && radiusDigest(plan.radius, plan.identity) !== confirmed) outcome = { ok: false, error: CHANGED_SINCE_CONFIRM };
    else {
      try {
        outcome = await plan.run(log);
      } catch (error) {
        outcome = { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }
    const result: FindingActionResult = outcome.ok
      ? { id: action.id, at: now(), ok: true }
      : { id: action.id, at: now(), ok: false, error: outcome.error };
    let updated: SecurityFinding | null = null;
    try {
      updated = await ledger.recordAction(finding.id, result, outcome.ok ? outcome.status : undefined);
    } catch (error) {
      // The action already happened; say so rather than lose it behind a write error.
      const why = error instanceof Error ? error.message : String(error);
      return failure(
        outcome.ok
          ? `${outcome.detail} The ledger could not record it (${why}).`
          : `${outcome.error} The ledger could not record it (${why}).`,
      );
    }
    if (!outcome.ok) return failure(outcome.error);
    return {
      ok: true,
      value: {
        actionId: action.id,
        ...(updated ? { finding: updated } : {}),
        detail: outcome.detail,
        ...(outcome.issueUrl ? { issueUrl: outcome.issueUrl } : {}),
      },
    };
  } catch (error) {
    return failure(error instanceof Error ? error.message : String(error));
  }
}
