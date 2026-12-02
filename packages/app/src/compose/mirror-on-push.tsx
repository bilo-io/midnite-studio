import { useCallback, useEffect, useRef, useState } from 'react';

import { forgeHostBridge } from '@midnite/studio-feature-forge-host/renderer';
import { pickForgeRemote } from '@midnite/studio-shared';

import { bridge } from '../services/bridge';
import { useRemotes } from '../services/queries';
import { useUiStore } from '../store/ui-store';

type MirrorPush = { enabled: boolean; mirrorUrl: string | null };

/** The local forge's copy of a repository: Theme B's import names it `<forge>/<owner>/<repo>.git`. */
export function localForgeRepoUrl(forgeUrl: string, owner: string, repo: string): string {
  return `${forgeUrl.replace(/\/+$/, '')}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}.git`;
}

/**
 * "Mirror on push" for the selected repository (Phase 119 Theme F): a switch over git-engine's option, which adds
 * the local forge as a second push URL of `origin` (and removes it again). The state is the repository's own
 * `git config`, read back after every change; main re-validates the URL and writes through the write queue. Each
 * push then goes to both targets separately, so a dead local forge never blocks the provider.
 *
 * Enabling needs the local forge running (its URL names the copy); disabling never does. Both are read again
 * whenever `refreshKey` changes (the host passes its tab, so starting the forge on Host and coming back counts).
 */
export function MirrorOnPushSection({ refreshKey }: { refreshKey?: string } = {}) {
  const repoId = useUiStore((s) => s.selectedRepoId);
  const remotes = useRemotes(repoId);
  const [status, setStatus] = useState<MirrorPush | null>(null);
  const [forgeUrl, setForgeUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Only the newest read lands: a repo switched mid-read (or an unmount) must not paint the previous repo's state.
  const latest = useRef(0);
  useEffect(() => () => void (latest.current += 1), []);
  const read = useCallback(async () => {
    const ticket = ++latest.current;
    if (!repoId) return setStatus(null);
    const api = bridge();
    const [push, host] = await Promise.all([
      api?.remotes.mirrorPushStatus({ repoId }).catch(() => null),
      forgeHostBridge()?.status().catch(() => null),
    ]);
    if (ticket !== latest.current) return;
    setStatus(push ? { enabled: push.enabled, mirrorUrl: push.mirrorUrl } : null);
    setForgeUrl(host?.ok && host.value.forge.state === 'running' ? host.value.forge.url : null);
  }, [repoId]);

  useEffect(() => {
    setError(null);
    void read();
  }, [read, refreshKey]);

  const origin = pickForgeRemote(remotes.data ?? [])?.forge ?? null;
  if (!repoId || status === null) return null;
  const target = forgeUrl && origin ? localForgeRepoUrl(forgeUrl, origin.owner, origin.repo) : null;

  const toggle = async (enabled: boolean): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const res = await bridge()?.remotes.mirrorPushSet(enabled ? { repoId, enabled, mirrorUrl: target ?? '' } : { repoId, enabled });
      if (!res) throw new Error('Mirror on push is not available in this window.');
      if (!res.ok) throw new Error(res.kind === 'error' ? res.message : 'The change conflicted with another write.');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      await read();
    }
  };

  const canEnable = status.enabled || target !== null;
  return (
    <section aria-label="Mirror on push" data-testid="mirror-on-push" className="flex flex-col gap-1 border-b border-border px-4 py-2 text-xs">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={status.enabled} disabled={busy || !canEnable} onChange={(e) => void toggle(e.target.checked)} />
        <span className="font-medium">Mirror on push</span>
        <span className="opacity-70">— every push of this repository also goes to the local forge.</span>
      </label>
      {status.enabled && status.mirrorUrl ? (
        <span className="opacity-70">
          Also pushing to <span className="font-mono">{status.mirrorUrl}</span>. A failed push to either is reported on its own.
        </span>
      ) : null}
      {!status.enabled && target === null ? (
        <span className="opacity-70">{origin ? 'Start the local forge (Host) and import this repository first.' : 'This repository has no forge remote to mirror.'}</span>
      ) : null}
      {error ? (
        <span role="alert" className="text-destructive">
          {error}
        </span>
      ) : null}
    </section>
  );
}
