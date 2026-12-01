import type { ReactNode } from 'react';
import { LuBox, LuCopy, LuHardDrive, LuPlay, LuServer } from 'react-icons/lu';

import { formatBytes } from '@midnite/studio-frame';
import type { ForgeHostRunnersStatus, ForgeHostStatus } from '@midnite/studio-shared';

import { useForgeHostRead } from '../data/use-forge-host';
import { FORGE_HOST_VIEWS } from '../nav';
import { relativeTime } from './relative-time';

const readStatus = (b: Parameters<Parameters<typeof useForgeHostRead>[0]>[0]) => b?.status();

/** The runners tile's sentence for each state (Theme D); the other rows are owned by their own themes. */
function runnersText(r: ForgeHostRunnersStatus): string {
  switch (r.state) {
    case 'not-set-up':
      return NOT_SET_UP[r.theme];
    case 'stopped':
      return 'The forge is stopped, so no runner is running.';
    case 'unregistered':
      return 'No runner is registered yet.';
    case 'online':
      return `${r.count} runner${r.count === 1 ? '' : 's'} registered, online.`;
    case 'offline':
      return `${r.count} runner${r.count === 1 ? '' : 's'} registered, offline.`;
    case 'error':
      return `Runners unavailable: ${r.message}`;
  }
}

const NOT_SET_UP: Record<'B' | 'D', string> = {
  B: 'Not set up — the local forge arrives with its container supervisor.',
  D: 'Not set up — runners arrive with local CI.',
};

function Tile({ title, icon: Icon, children, onOpen, testId }: { title: string; icon: typeof LuBox; children: ReactNode; onOpen?: () => void; testId: string }) {
  const body = (
    <>
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Icon aria-hidden className="h-4 w-4 opacity-70" />
        {title}
      </div>
      <div className="text-xs opacity-80">{children}</div>
    </>
  );
  const cls = 'flex min-h-[96px] flex-col gap-2 rounded-lg border border-border p-4 text-left';
  return onOpen ? (
    <button type="button" className={`${cls} hover:bg-accent`} onClick={onOpen} data-testid={testId}>
      {body}
    </button>
  ) : (
    <section className={cls} aria-label={title} data-testid={testId}>
      {body}
    </section>
  );
}

function MirrorsSummary({ mirrors }: { mirrors: ForgeHostStatus['mirrors'] }) {
  if (mirrors.error) return <span className="text-destructive">mirrors.json could not be read: {mirrors.error}</span>;
  if (mirrors.selected === 0) return <span>No repos picked yet. Pick the repos to mirror.</span>;
  const parts = [`${mirrors.selected} picked`, `${mirrors.ok} ok`];
  if (mirrors.degraded > 0) parts.push(`${mirrors.degraded} degraded`);
  if (mirrors.failed > 0) parts.push(`${mirrors.failed} failed`);
  if (mirrors.pending > 0) parts.push(`${mirrors.pending} not run yet`);
  return (
    <span className="flex flex-col gap-1">
      <span>{parts.join(' · ')}</span>
      <span className="opacity-70">
        {mirrors.lastRunAt ? `Last run ${relativeTime(mirrors.lastRunAt)}` : 'No run yet'} · {mirrors.interval}
      </span>
    </span>
  );
}

/**
 * Midnite Git's host dashboard (Phase 119 Theme C): one screen over the runtime, the forge, runners, mirrors
 * and storage. Rows whose theme has not landed say so instead of pretending; the mirrors tile opens the picker.
 */
export function ForgeHostDashboard({ onView }: { onView?: (view: string) => void }) {
  const { data, error, loading, reload } = useForgeHostRead(readStatus);
  return (
    <div className="flex h-full flex-col gap-4 overflow-auto p-6" data-testid="git-host-dashboard">
      <header className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Host</h2>
        <button type="button" className="rounded px-3 py-1.5 text-xs hover:bg-accent" onClick={reload} disabled={loading}>
          Refresh
        </button>
      </header>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {data ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          <Tile title="Container runtime" icon={LuBox} testId="tile-runtime">
            {NOT_SET_UP[data.runtime.theme]}
          </Tile>
          <Tile title="Forge" icon={LuServer} testId="tile-forge">
            {NOT_SET_UP[data.forge.theme]}
          </Tile>
          <Tile title="Runners" icon={LuPlay} testId="tile-runners">
            {runnersText(data.runners)}
          </Tile>
          <Tile title="Mirrors" icon={LuCopy} testId="tile-mirrors" onOpen={onView ? () => onView(FORGE_HOST_VIEWS.mirrors) : undefined}>
            <MirrorsSummary mirrors={data.mirrors} />
          </Tile>
          <Tile title="Storage" icon={LuHardDrive} testId="tile-storage">
            {data.storage.roots.map((root) => (
              <span key={root.path} className="block">
                {root.label}: {root.bytes === null ? 'nothing on disk yet' : `${root.truncated ? 'at least ' : ''}${formatBytes(root.bytes)}`} <span className="opacity-60">({root.path})</span>
              </span>
            ))}
          </Tile>
        </div>
      ) : loading && !error ? (
        <p className="text-sm opacity-70">Loading…</p>
      ) : null}
    </div>
  );
}
