import { mkdir, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { ContainerExec } from '../container/exec-port';
import type { ForgejoAdminApi } from '../runner/forgejo-admin-api';
import { shq } from './host-runner-account';
import { routeRunsOn } from './host-runner-labels';
import { hostTicketName, hostTicketText, HOST_TICKET_PATTERNS } from './host-runner-supervisor';
import { hostJobDecision, parseHostRunFacts, type HostJobRefusal } from './host-runner-trust';

/**
 * The host runner's dispatcher (Phase 119 Theme L.1, L.3, L.4): the app-side half that decides which waiting macOS
 * job the host runner takes. On each tick it lists the trusted repositories' waiting jobs on the forge, reads each
 * run's trust facts, and runs {@link hostJobDecision}; a job that passes gets an ephemeral, repo-scoped runner
 * registration and one ticket in the supervisor's dispatch folder. A job that fails is recorded as a refusal for the
 * dashboard and never handed over.
 *
 * One job at a time: no new ticket while one is still waiting in the folder, and the supervisor runs tickets one
 * after another, so at most one host job runs and one waits.
 *
 * The admin token stays with the app; the account only ever sees the ephemeral registration on its own ticket.
 */

export type HostDispatchApi = Required<Pick<ForgejoAdminApi, 'waitingJobs' | 'runDetail' | 'collaboratorPermission' | 'registerEphemeralRunner'>>;

/** Where tickets go: this Mac's dispatch folder, or another Mac's over SSH (Theme L.6). */
export type HostTicketSink = {
  /** A ticket is still waiting to be taken. */
  busy(): Promise<boolean>;
  write(name: string, text: string): Promise<void>;
};

export type HostRefusal = { repo: string; runId: number; job: string; reason: HostJobRefusal; message: string; at: string };

export type HostDispatcherOptions = {
  /** The admin client, or null while the forge is down or its token is not in the vault. */
  api: () => Promise<HostDispatchApi | null>;
  trustedRepos: () => Promise<readonly string[]>;
  sink: HostTicketSink;
  /** The forge URL the host runner dials, or null when there is none to dial. */
  instanceUrl: () => string | null;
  now?: () => number;
  log?: (line: string) => void;
};

export type HostDispatchTick = { dispatched: string | null; refused: HostRefusal[] };

export type HostDispatcher = {
  tick(): Promise<HostDispatchTick>;
  /** The latest refusals, newest first (at most {@link MAX_REFUSALS}). */
  refusals(): HostRefusal[];
};

const MAX_REFUSALS = 20;
const MAX_SEEN = 500;
/** Refusals that cannot change on a later look; the others (approval, unreadable facts) are looked at again. */
const FINAL: ReadonlySet<HostJobRefusal> = new Set(['untrusted-repo', 'not-a-host-job', 'fork-pr', 'not-collaborator']);
const isHost = (runsOn: readonly string[]): boolean => routeRunsOn(runsOn, { hostRunner: true }).kind === 'host';

export function createHostDispatcher(options: HostDispatcherOptions): HostDispatcher {
  const now = options.now ?? Date.now;
  const log = options.log ?? (() => undefined);
  /** Job ids already handed over or finally refused, so a tick never dispatches or reports one twice. */
  const seen = new Map<number, 'dispatched' | 'refused'>();
  let refusals: HostRefusal[] = [];
  let running: Promise<HostDispatchTick> | null = null;

  const remember = (id: number, what: 'dispatched' | 'refused'): void => {
    seen.set(id, what);
    if (seen.size > MAX_SEEN) seen.delete(seen.keys().next().value as number);
  };
  const refuse = (r: HostRefusal): void => {
    refusals = [r, ...refusals.filter((x) => !(x.runId === r.runId && x.job === r.job && x.repo === r.repo))].slice(0, MAX_REFUSALS);
  };

  async function once(): Promise<HostDispatchTick> {
    const refused: HostRefusal[] = [];
    const url = options.instanceUrl();
    if (url === null || !HOST_TICKET_PATTERNS.url.test(url)) return { dispatched: null, refused };
    const trusted = await options.trustedRepos();
    if (trusted.length === 0) return { dispatched: null, refused };
    if (await options.sink.busy()) return { dispatched: null, refused };
    const api = await options.api();
    if (api === null) return { dispatched: null, refused };

    for (const full of trusted) {
      const [owner, repo] = full.split('/') as [string, string];
      // No label filter: whether the forge ANDs or ORs `labels` is not pinned down, so every waiting job is listed
      // and routed here by the same rule the decision uses.
      const waiting = await api.waitingJobs(owner, repo, []);
      if (!waiting.ok) {
        log(`forge-host: host runner: ${full}: ${waiting.kind === 'error' ? waiting.message : 'listing failed'}`);
        continue;
      }
      for (const job of waiting.value) {
        if (seen.has(job.id) || !isHost(job.runsOn)) continue;
        const detail = await api.runDetail(owner, repo, job.runId);
        const facts = parseHostRunFacts(detail.ok ? detail.value : null);
        const permission = facts.triggerUser === null ? null : await api.collaboratorPermission(owner, repo, facts.triggerUser);
        const decision = hostJobDecision(
          { repo: full, runsOn: job.runsOn, ...facts, triggerPermission: permission?.ok ? permission.value : null },
          { trustedRepos: trusted },
          isHost,
        );
        if (!decision.run) {
          const r: HostRefusal = { repo: full, runId: job.runId, job: job.name, reason: decision.reason, message: decision.message, at: new Date(now()).toISOString() };
          refused.push(r);
          refuse(r);
          if (FINAL.has(decision.reason)) remember(job.id, 'refused');
          log(`forge-host: host runner refused ${full} run ${job.runId} (${job.name}): ${decision.reason}`);
          continue;
        }
        const runner = await api.registerEphemeralRunner(owner, repo, `midnite-macos-${job.runId}-${job.id}`);
        if (!runner.ok) {
          log(`forge-host: host runner: ${runner.kind === 'error' ? runner.message : 'registration failed'}`);
          return { dispatched: null, refused };
        }
        const name = hostTicketName(now(), job.runId, job.id);
        await options.sink.write(name, hostTicketText({ name, handle: job.handle, uuid: runner.value.uuid, token: runner.value.token, url }));
        remember(job.id, 'dispatched');
        log(`forge-host: host runner took ${full} run ${job.runId} (${job.name})`);
        return { dispatched: name, refused };
      }
    }
    return { dispatched: null, refused };
  }

  return {
    // Ticks never overlap: a slow forge would otherwise let two ticks hand the same job over.
    tick() {
      if (running) return running;
      running = once()
        .catch((error: unknown) => {
          log(`forge-host: host runner tick failed: ${error instanceof Error ? error.message : String(error)}`);
          return { dispatched: null, refused: [] };
        })
        .finally(() => {
          running = null;
        });
      return running;
    },
    refusals: () => [...refusals],
  };
}

/**
 * This Mac's dispatch folder (created by the administrator, owned by the Mac's owner, 0700). A ticket is written
 * 0600 under a temporary name and renamed, so the supervisor never reads half of one.
 */
export function localTicketSink(dir: string): HostTicketSink {
  return {
    async busy() {
      const names = await readdir(dir).catch(() => null);
      // A missing folder means the setup steps have not run: report busy so nothing is registered for nobody.
      return names === null || names.some((n) => n.endsWith('.ticket'));
    },
    async write(name, text) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const tmp = join(dir, `${name}.tmp`);
      await writeFile(tmp, text, { mode: 0o600 });
      await rename(tmp, join(dir, `${name}.ticket`));
    },
  };
}

/**
 * Another Mac's dispatch folder over SSH (Theme L.6, through Theme K's reachability): `target` is `user@host` on the
 * tailnet or LAN, with key-based login set up by the administrator. The ticket travels on SSH's stdin from an
 * environment variable, never in an argument vector.
 */
export function sshTicketSink(options: { exec: ContainerExec; target: string; dispatchDir: string }): HostTicketSink {
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}@[A-Za-z0-9.-]{1,253}$/.test(options.target)) throw new Error('Invalid SSH target: expected user@host.');
  const dir = shq(options.dispatchDir);
  const ssh = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '--', options.target];
  return {
    async busy() {
      const r = await options.exec('ssh', [...ssh, `ls -1 ${dir}`]);
      if (!r.ok || r.exitCode !== 0) return true;
      return r.stdout.split('\n').some((n) => n.trim().endsWith('.ticket'));
    },
    async write(name, text) {
      if (!HOST_TICKET_PATTERNS.name.test(name)) throw new Error('Invalid ticket name.');
      const remote = `umask 077; cat > ${dir}/${name}.tmp && mv ${dir}/${name}.tmp ${dir}/${name}.ticket`;
      const r = await options.exec('/bin/sh', ['-c', 'printf %s "$HOST_TICKET" | ssh "$@"', 'sh', ...ssh, remote], { env: { HOST_TICKET: text } });
      if (!r.ok || r.exitCode !== 0) throw new Error(`Could not hand the ticket to ${options.target}.`);
    },
  };
}
