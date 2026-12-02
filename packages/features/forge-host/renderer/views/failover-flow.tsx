import { useState, type ReactNode } from 'react';

import { useFrameChrome } from '@midnite/studio-frame';
import type { ForgeHostReplayReport, ForgeHostRestoreResult, ForgeHostStatus } from '@midnite/studio-shared';

import { confirmReplayMetadata, confirmRestoreMirror, type RestoreTarget } from '../confirms';
import { unwrap, forgeHostBridge, useForgeHostRead } from '../data/use-forge-host';

/**
 * The failover runbook as a guided flow (Phase 119 Theme G), the dashboard's twin of `docs/MIDNITE_GIT.md`
 * §Failover. Two situations, each a short list of steps; the steps that can be done from here are buttons
 * (every destructive or pushing one behind its confirm), the rest say what to do on the provider.
 */
type Scenario = 'down' | 'tokens';

// A bridge without `picker` (an older host) leaves the mirror list empty rather than throwing into the dashboard.
const readPicker = (b: Parameters<Parameters<typeof useForgeHostRead>[0]>[0]) => (typeof b?.picker === 'function' ? b.picker() : undefined);
const smallButton = 'rounded border border-border px-2 py-1 text-xs hover:bg-accent disabled:opacity-50';
const input = 'w-full rounded border border-border bg-background px-2 py-1 font-mono text-xs';

function Step({ n, title, children }: { n: number; title: string; children?: ReactNode }) {
  return (
    <li className="flex flex-col gap-1">
      <span className="font-semibold">
        {n}. {title}
      </span>
      {children ? <span className="flex flex-col gap-1 opacity-90">{children}</span> : null}
    </li>
  );
}

export function FailoverFlow({ status, reload }: { status: ForgeHostStatus; reload: () => void }) {
  const dialogs = useFrameChrome().useDialogs();
  const { data: picker } = useForgeHostRead(readPicker);
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [key, setKey] = useState('');
  const [url, setUrl] = useState('');
  const [create, setCreate] = useState(false);
  const [restored, setRestored] = useState<ForgeHostRestoreResult | null>(null);
  const [replayed, setReplayed] = useState<ForgeHostReplayReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onDisk = (picker?.rows ?? []).filter((r) => r.onDisk);
  const selected = key || onDisk[0]?.key || '';
  const forgeUrl = status.forge.state === 'running' ? status.forge.url : null;
  const drillFailed = status.drill?.results.filter((r) => !r.ok).length ?? 0;
  const target: RestoreTarget | null = scenario === 'down' ? { kind: 'forgejo' } : url.trim() ? { kind: 'url', url: url.trim(), ...(create ? { create: true } : {}) } : null;

  const startForge = async (): Promise<void> => {
    setError(null);
    try {
      unwrap(await forgeHostBridge()?.forgeStart());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      reload();
    }
  };

  const mirrorPicker = (
    <label className="flex flex-col gap-1">
      <span className="opacity-70">Mirror to restore</span>
      <select className={input} value={selected} onChange={(e) => setKey(e.target.value)} aria-label="Mirror to restore">
        {onDisk.length === 0 ? <option value="">No mirror on disk yet</option> : null}
        {onDisk.map((r) => (
          <option key={r.key} value={r.key}>
            {r.key}
          </option>
        ))}
      </select>
    </label>
  );

  const restore = (
    <span className="flex flex-col gap-1">
      {mirrorPicker}
      {scenario === 'tokens' ? (
        <>
          <input className={input} placeholder="URL of the new, empty repository" aria-label="New remote URL" value={url} onChange={(e) => setUrl(e.target.value)} />
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={create} onChange={(e) => setCreate(e.target.checked)} />
            <span>Create it for me (private: on GitHub as your `gh` account, on a Forgejo host as its account in Studio)</span>
          </label>
        </>
      ) : null}
      <span>
        <button
          type="button"
          className={smallButton}
          disabled={!selected || target === null || (scenario === 'down' && status.forge.state !== 'running')}
          onClick={() => target && confirmRestoreMirror(dialogs, selected, target, (r) => (setRestored(r), reload()))}
        >
          Restore…
        </button>
      </span>
      {restored ? (
        <span data-testid="failover-restored">
          Restored {restored.refs} refs to <span className="font-mono">{restored.target}</span> ({restored.mode === 'mirror' ? 'exact mirror' : 'branches and tags'}).
        </span>
      ) : null}
    </span>
  );

  const replayUrl = scenario === 'down' ? (forgeUrl && selected ? `${forgeUrl.replace(/\/$/, '')}/${selected.split('/').slice(1).join('/')}.git` : '') : url.trim();
  const replay = (
    <span className="flex flex-col gap-1">
      <span>Optional, best effort: issues and comments are re-created, authors, dates and the rest are not (the confirm lists everything).</span>
      <span>
        <button type="button" className={smallButton} disabled={!selected || !replayUrl} onClick={() => confirmReplayMetadata(dialogs, selected, replayUrl, (r) => (setReplayed(r), reload()))}>
          Re-create issues…
        </button>
      </span>
      {replayed ? (
        <span data-testid="failover-replayed" className="flex flex-col gap-1">
          <span>
            {replayed.issues.created} issues ({replayed.issues.closed} closed, {replayed.issues.failed} failed), {replayed.comments.created} comments re-created.
          </span>
          {replayed.problems.map((p) => (
            <span key={p} className="text-destructive">
              {p}
            </span>
          ))}
          <span className="font-semibold">Lost for good</span>
          <ul className="list-disc pl-4">
            {replayed.losses.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </span>
      ) : null}
    </span>
  );

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border p-4" aria-label="Failover" data-testid="failover-flow">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">If a forge goes away</h3>
        <span className="flex gap-2">
          <button type="button" className={smallButton} aria-pressed={scenario === 'down'} onClick={() => setScenario(scenario === 'down' ? null : 'down')}>
            GitHub is down
          </button>
          <button type="button" className={smallButton} aria-pressed={scenario === 'tokens'} onClick={() => setScenario(scenario === 'tokens' ? null : 'tokens')}>
            Every token is burnt
          </button>
        </span>
      </div>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      {scenario === 'down' ? (
        <ol className="flex flex-col gap-3 text-xs">
          <Step n={1} title="Check the mirrors are fresh">
            <span>
              {status.mirrors.ok} of {status.mirrors.selected} mirrors ok{status.mirrors.lastRunAt ? '' : ' (none has run yet)'}. A mirror holds every branch and tag as of its last run.
            </span>
            {drillFailed > 0 ? <span className="text-destructive">{drillFailed} failed the last drill: restore from another before trusting these.</span> : null}
          </Step>
          <Step n={2} title="Start the local forge">
            {status.forge.state === 'running' ? (
              <span>Running at {status.forge.url}.</span>
            ) : (
              <span>
                <button type="button" className={smallButton} onClick={() => void startForge()}>
                  Start the local forge
                </button>
              </span>
            )}
          </Step>
          <Step n={3} title="Restore the mirror into it">
            {restore}
          </Step>
          <Step n={4} title="Re-create the issues you need">
            {replay}
          </Step>
          <Step n={5} title="Work against the local forge">
            <span>The repository now has a second remote on the local forge; pushes can go to both once GitHub is back. Nothing here changes GitHub.</span>
          </Step>
        </ol>
      ) : null}
      {scenario === 'tokens' ? (
        <ol className="flex flex-col gap-3 text-xs">
          <Step n={1} title="Your mirrors need no token">
            <span>They are bare repositories on this Mac. Read them as they are, and restore from them. The drill proves they open.</span>
          </Step>
          <Step n={2} title="Make a new, empty repository">
            <span>On the host you want (a new GitHub account, GitLab, your own), create an empty repository with no README, then sign in to that host so git can push. On GitHub or a Forgejo host, tick “Create it for me” below and the restore makes it.</span>
          </Step>
          <Step n={3} title="Restore the mirror into it">
            {restore}
          </Step>
          <Step n={4} title="Re-create the issues you need">
            {replay}
          </Step>
          <Step n={5} title="Point your clones at it">
            <span className="font-mono">git remote set-url origin &lt;new URL&gt;</span>
            <span>Then add the new host&apos;s account in Studio, so the mirror refreshes from it. Rotate every credential that was exposed.</span>
          </Step>
        </ol>
      ) : null}
      {scenario === null ? <p className="text-xs opacity-70">Pick the situation to see the steps. The same runbook is in docs/MIDNITE_GIT.md.</p> : null}
    </section>
  );
}
