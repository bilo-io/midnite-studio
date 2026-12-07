import { useState } from 'react';

import {
  FORGE_HOST_RUNNER_MAX_TRUSTED,
  ForgeHostHostRunnerSettingsSchema,
  type ForgeHostHostRunnerSettings,
  type ForgeHostHostRunnerSetup,
  type ForgeHostHostRunnerStatus,
} from '@midnite/studio-shared';

import { forgeHostBridge, unwrap } from '../data/use-forge-host';
import { relativeTime } from './relative-time';

/**
 * The macOS host runner (Phase 119 Theme L). A host job is a process on this Mac, not a container, and the copy says
 * so before anything else: the dashboard lists Theme E's guarantees with the ones that do not hold marked as such.
 */

const STATUS_LABEL: Record<ForgeHostHostRunnerStatus['guarantees'][number]['status'], string> = {
  enforced: 'holds',
  partial: 'partly holds',
  'does-not-hold': 'does not hold',
};

const REASON_LABEL: Record<string, string> = {
  'fork-pr': 'fork pull request',
  'not-collaborator': 'not a collaborator',
  'awaiting-approval': 'awaiting approval',
  'untrusted-repo': 'untrusted repository',
  unverifiable: 'could not verify',
  'not-a-host-job': 'not a host job',
  'forge-too-old': 'this Forgejo cannot say which run (needs 16+)',
};

export function HostRunnerSummary({ host }: { host: ForgeHostHostRunnerStatus }) {
  const problems = host.findings.filter((f) => !f.ok);
  const tools = host.toolchain ?? [];
  return (
    <div className="flex flex-col gap-2" data-testid="host-runner">
      <p role="note" className="font-medium" data-testid="host-runner-warning">
        Not a container. macOS jobs run directly on this Mac as a separate, non-admin account, one at a time, for trusted repositories only.
      </p>
      <span className="block" data-testid="host-runner-state">
        {host.installed ? 'Supervisor installed.' : 'Not set up yet: generate the steps below and run them as an administrator.'}{' '}
        {host.trustedRepos.length === 0 ? 'No repository is trusted, so no host job runs.' : `Trusted: ${host.trustedRepos.join(', ')}.`}
      </span>
      {host.target?.kind === 'remote' ? (
        <span className="block" data-testid="host-runner-target">
          Jobs go to {host.target.remoteMac} over SSH.{host.target.note ? <span className="text-destructive"> {host.target.note}</span> : null}
        </span>
      ) : null}
      <details data-testid="host-runner-guarantees">
        <summary className="cursor-pointer">What holds and what does not</summary>
        <ul className="ml-4 list-disc">
          {host.guarantees.map((g) => (
            <li key={g.id} data-status={g.status}>
              <b>{STATUS_LABEL[g.status]}</b>: {g.note}
            </li>
          ))}
        </ul>
      </details>
      {problems.length > 0 ? (
        <ul className="ml-4 list-disc text-destructive" aria-label="Isolation problems" data-testid="host-runner-findings">
          {problems.map((f) => (
            <li key={f.id}>{f.message}</li>
          ))}
        </ul>
      ) : null}
      {host.refusals.length > 0 ? (
        <details data-testid="host-runner-refusals">
          <summary className="cursor-pointer">Refused jobs ({host.refusals.length})</summary>
          <ul className="ml-4 list-disc">
            {host.refusals.map((r) => (
              <li key={`${r.repo}-${r.runId}-${r.job}`}>
                {r.repo} {r.runId > 0 ? `run ${r.runId} · ` : ''}{r.job}: {REASON_LABEL[r.reason] ?? r.reason} ({relativeTime(r.at)})
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {tools.length > 0 ? (
        <details data-testid="host-runner-toolchain">
          <summary className="cursor-pointer">Missing tools ({tools.length})</summary>
          <ul className="ml-4 list-disc">
            {tools.map((f) => (
              <li key={`${f.repo}-${f.runId}-${f.job}-${f.action}`}>
                {f.repo} run {f.runId} · {f.job}: {f.message} ({relativeTime(f.at)})
                {f.fix ? <pre className="mt-1 overflow-x-auto whitespace-pre rounded bg-muted p-2 text-[11px]">{f.fix}</pre> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {host.recent.length > 0 ? (
        <ul className="ml-4 list-disc" aria-label="Recent host jobs" data-testid="host-runner-recent">
          {host.recent.slice(0, 5).map((r) => (
            <li key={r.ticket}>
              {r.result === 'done' ? (r.exitCode === 0 ? 'passed' : `exit ${r.exitCode ?? '?'}`) : r.result} · {Math.round(r.seconds / 60)} min · {relativeTime(r.finishedAt)}
            </li>
          ))}
        </ul>
      ) : null}
      <HostRunnerSetup />
    </div>
  );
}

/** Stages the generated supervisor and LaunchDaemon, then shows the steps; this app runs none of them. */
function HostRunnerSetup() {
  const [setup, setSetup] = useState<ForgeHostHostRunnerSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const generate = async (): Promise<void> => {
    setError(null);
    try {
      setSetup(unwrap(await forgeHostBridge()?.hostRunnerSetup()));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="flex flex-col gap-1" data-testid="host-runner-setup">
      <button type="button" className="self-start rounded px-2 py-1 hover:bg-accent" onClick={() => void generate()}>
        Generate setup steps
      </button>
      {setup ? (
        <>
          <p>
            Written for you to read: {setup.staged.map((p) => <code key={p} className="mr-1 break-all">{p}</code>)}. Steps marked admin need
            sudo; Midnyte Git never runs them.
          </p>
          <ol className="ml-4 list-decimal" data-testid="host-runner-steps">
            {setup.steps.map((step) => (
              <li key={step.title}>
                {step.title}
                {step.admin ? <b> (admin)</b> : null}
                <pre className="mt-1 overflow-x-auto whitespace-pre rounded bg-muted p-2 text-[11px]">{step.commands.join('\n')}</pre>
              </li>
            ))}
          </ol>
        </>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** The textarea's lines as settings, or the first problem in words. */
export function hostRunnerTrustParse(
  text: string,
  timeout: string,
  remoteMac = '',
): { ok: true; value: ForgeHostHostRunnerSettings } | { ok: false; message: string } {
  const repos = [...new Set(text.split(/[\s,]+/).map((r) => r.trim()).filter(Boolean))];
  if (repos.length > FORGE_HOST_RUNNER_MAX_TRUSTED) return { ok: false, message: `At most ${FORGE_HOST_RUNNER_MAX_TRUSTED} repositories.` };
  const minutes = timeout.trim() === '' ? undefined : Number(timeout);
  const remote = remoteMac.trim();
  const value = { trustedRepos: repos, ...(minutes === undefined ? {} : { timeoutMinutes: minutes }), ...(remote === '' ? {} : { remoteMac: remote }) };
  const parsed = ForgeHostHostRunnerSettingsSchema.safeParse(value);
  if (parsed.success) return { ok: true, value: parsed.data };
  if (remote !== '' && !ForgeHostHostRunnerSettingsSchema.shape.remoteMac.safeParse(remote).success)
    return { ok: false, message: `“${remote}” is not a Mac to reach. Use user@host, or leave it empty for this Mac.` };
  const bad = repos.find((r) => !ForgeHostHostRunnerSettingsSchema.shape.trustedRepos.element.safeParse(r).success);
  return { ok: false, message: bad ? `“${bad}” is not a repository. Use owner/name.` : 'The time limit is whole minutes, 1 to 360.' };
}

/** Settings ▸ Midnite Git ▸ macOS host runner: which repositories' macOS jobs may run on this Mac, and for how long. */
export function HostRunnerTrustSection({
  hostRunner,
  onSave,
  disabled,
}: {
  hostRunner: ForgeHostHostRunnerSettings | undefined;
  onSave: (next: ForgeHostHostRunnerSettings) => void;
  disabled?: boolean;
}) {
  const [repos, setRepos] = useState(() => (hostRunner?.trustedRepos ?? []).join('\n'));
  const [timeout, setTimeoutText] = useState(() => (hostRunner?.timeoutMinutes ? String(hostRunner.timeoutMinutes) : ''));
  const [remoteMac, setRemoteMac] = useState(() => hostRunner?.remoteMac ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const save = () => {
    const parsed = hostRunnerTrustParse(repos, timeout, remoteMac);
    if (!parsed.ok) return setProblem(parsed.message);
    setProblem(null);
    onSave(parsed.value);
  };
  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled} data-testid="git-settings-host-runner">
      <legend className="mb-1 text-sm font-semibold">macOS host runner</legend>
      <p className="text-xs opacity-70">
        Jobs with runs-on macos-latest, macos-14 or macos-15 from these repositories run directly on this Mac, not in a container, as a separate
        non-admin account with a fresh home per job. A pull request from a fork, or from anyone without write access, never runs here. One job at
        a time; it has this Mac&apos;s network and can read whatever any account can.
      </p>
      <textarea
        aria-label="Trusted repositories"
        className="min-h-[64px] rounded-md border px-2 py-1 font-mono text-xs"
        value={repos}
        onChange={(e) => setRepos(e.target.value)}
        placeholder="owner/name, one per line"
      />
      <label className="flex items-center gap-2 text-xs">
        Time limit per job (minutes)
        <input aria-label="Host job time limit" className="w-20 rounded-md border px-2 py-1" inputMode="numeric" value={timeout} onChange={(e) => setTimeoutText(e.target.value)} placeholder="60" />
      </label>
      <label className="flex flex-col gap-1 text-xs">
        Run jobs on another Mac (optional)
        <input
          aria-label="Remote Mac"
          className="rounded-md border px-2 py-1 font-mono"
          value={remoteMac}
          onChange={(e) => setRemoteMac(e.target.value)}
          placeholder="Empty: this Mac. Or user@mac-mini.local"
        />
        <span className="opacity-70">
          The other Mac runs the same setup steps and takes jobs over SSH (key-based login). It reaches the forge through Tailscale or LAN
          reachability, so turn that on first.
        </span>
      </label>
      <button type="button" className="self-start rounded px-2 py-1 text-xs hover:bg-accent" onClick={save}>
        Save trusted repositories
      </button>
      {problem ? (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      ) : null}
    </fieldset>
  );
}
