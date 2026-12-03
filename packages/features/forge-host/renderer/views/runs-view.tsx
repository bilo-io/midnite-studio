import { useState } from 'react';

import type { ForgeHostArtifactsResult, ForgeHostRun } from '@midnite/studio-shared';

import { forgeHostBridge, unwrap } from '../data/use-forge-host';

const field = 'rounded-md border px-2 py-1 text-xs';

/**
 * The local forge's runs (Phase 119 Theme E): a repo's recent runs and, per run, a download of its artefacts.
 * A download lands quarantined (`com.apple.quarantine` plus a SHA-256 manifest) in `~/Midnite/Git/artifacts/<run>/`
 * and is never opened or extracted here; the answer names the folder and the file count.
 */
export function RunsView() {
  const [owner, setOwner] = useState('');
  const [repo, setRepo] = useState('');
  const [runs, setRuns] = useState<ForgeHostRun[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | 'list' | null>(null);
  const [downloads, setDownloads] = useState<Record<number, ForgeHostArtifactsResult | string>>({});

  async function load() {
    setBusy('list');
    setError(null);
    try {
      setRuns(unwrap(await forgeHostBridge()?.runs({ owner: owner.trim(), repo: repo.trim() })));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function download(runId: number) {
    setBusy(runId);
    try {
      const result = unwrap(await forgeHostBridge()?.downloadArtifacts({ owner: owner.trim(), repo: repo.trim(), runId }));
      setDownloads((d) => ({ ...d, [runId]: result }));
    } catch (e) {
      setDownloads((d) => ({ ...d, [runId]: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  }

  const ready = owner.trim() !== '' && repo.trim() !== '' && busy === null;
  return (
    <section className="flex flex-col gap-3 p-4 text-sm" data-testid="forge-runs" aria-label="Runs">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) void load();
        }}
      >
        <input aria-label="Owner" className={field} placeholder="owner" value={owner} onChange={(e) => setOwner(e.target.value)} />
        <input aria-label="Repository" className={field} placeholder="repo" value={repo} onChange={(e) => setRepo(e.target.value)} />
        <button type="submit" className={field} disabled={!ready} data-testid="runs-load">
          {busy === 'list' ? 'Loading…' : 'List runs'}
        </button>
      </form>
      {error ? (
        <p role="alert" data-testid="runs-error">
          {error}
        </p>
      ) : null}
      {runs !== null && runs.length === 0 ? <p data-testid="runs-empty">No runs yet.</p> : null}
      {runs !== null && runs.length > 0 ? (
        <ul className="flex flex-col gap-1" aria-label="Recent runs">
          {runs.map((run) => {
            const done = downloads[run.id];
            return (
              <li key={run.id} className="flex flex-wrap items-center gap-2" data-testid={`run-${run.id}`}>
                <span className="font-medium">{run.name || `Run ${run.id}`}</span>
                <span className="opacity-70">
                  {run.status}
                  {run.branch ? ` · ${run.branch}` : ''}
                  {run.sha ? ` · ${run.sha.slice(0, 7)}` : ''}
                </span>
                <button type="button" className={field} disabled={busy !== null} onClick={() => void download(run.id)} data-testid={`run-download-${run.id}`}>
                  {busy === run.id ? 'Downloading…' : 'Download artefacts'}
                </button>
                {typeof done === 'string' ? (
                  <span role="alert" data-testid={`run-download-error-${run.id}`}>
                    {done}
                  </span>
                ) : done ? (
                  <span data-testid={`run-download-done-${run.id}`}>
                    {done.files} file{done.files === 1 ? '' : 's'} quarantined in <code>{done.dir}</code>
                    {done.skippedExpired > 0 ? ` (${done.skippedExpired} expired, skipped)` : ''}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
