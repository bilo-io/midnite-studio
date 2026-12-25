import { useState, type ReactNode } from 'react';
import { LuBox, LuCopy, LuGlobe, LuHardDrive, LuLaptop, LuPlay, LuServer, LuShieldCheck, LuTrash2 } from 'react-icons/lu';

import { formatBytes, useFrameChrome } from '@midnite/studio-frame';
import type { ForgeHostDrillStatus, ForgeHostImportResult, ForgeHostRunner, ForgeHostRunnersStatus, ForgeHostStatus, StorageCategoryStatus } from '@midnite/studio-shared';

import { confirmStopForge, jobCountsFor, removeRunnerWithConfirm, runnerJobCounts } from '../confirms';
import { forgeHostBridge, unwrap, useForgeHostRead } from '../data/use-forge-host';
import { FORGE_HOST_VIEWS } from '../nav';
import { LfsSummary } from './lfs-views';
import { HostRunnerSummary } from './host-runner-views';
import { RunnerSandboxSummary } from './runner-sandbox-views';
import { ReachabilitySummary } from './reach-views';
import { FailoverFlow } from './failover-flow';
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

const RUNTIME_NAMES: Record<'apple-container' | 'colima' | 'docker', string> = {
  'apple-container': 'Apple container',
  colima: 'Colima',
  docker: 'Docker',
};

const START_MODE_LINE: Record<'always' | 'while-open' | 'manual', string> = {
  always: 'Starts with the app and keeps running after quit.',
  'while-open': 'Starts with the app and stops on quit.',
  manual: 'Starts only from here.',
};

function RuntimeSummary({ runtime }: { runtime: ForgeHostStatus['runtime'] }) {
  switch (runtime.state) {
    case 'not-set-up':
      return <>{NOT_SET_UP[runtime.theme]}</>;
    case 'detected':
      return (
        <span>
          {RUNTIME_NAMES[runtime.kind]}
          {runtime.version ? ` ${runtime.version}` : ''} · running
        </span>
      );
    case 'missing':
      return <span className="text-destructive">{runtime.reason}</span>;
  }
}

const smallButton = 'rounded border border-border px-2 py-1 text-xs hover:bg-accent disabled:opacity-50';

/** The forge row: its state, Start / Stop, and an import of the mirrors into it once it runs. */
function ForgeSummary({ forge, runners, reload }: { forge: ForgeHostStatus['forge']; runners: ForgeHostRunnersStatus; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [imported, setImported] = useState<ForgeHostImportResult[] | null>(null);
  const act = async (run: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    setActionError(null);
    try {
      await run();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      reload();
    }
  };
  const start = () => act(async () => unwrap(await forgeHostBridge()?.forgeStart()));
  const dialogs = useFrameChrome().useDialogs();
  // Stopping cuts short whatever CI is running on it: always through the blast-radius confirm, with the runners
  // row's counts (busy runners, the forge's queue); what the forge could not count, the confirm says in words.
  const stop = () => confirmStopForge(dialogs, jobCountsFor(runners), () => void act(async () => unwrap(await forgeHostBridge()?.forgeStop())));
  const importAll = () =>
    act(async () => {
      setImported(unwrap(await forgeHostBridge()?.importMirrors()).results);
    });

  let body: ReactNode;
  let actions: ReactNode = null;
  switch (forge.state) {
    case 'not-set-up':
      return <>{NOT_SET_UP[forge.theme]}</>;
    case 'running':
      body = (
        <span className="flex flex-col gap-1">
          <span>
            Forgejo {forge.version} at <span className="font-mono">{forge.url}</span>
          </span>
          {forge.owned ? null : <span className="opacity-70">Started by the other midnite app.</span>}
        </span>
      );
      actions = (
        <>
            <button type="button" className={smallButton} onClick={() => void importAll()} disabled={busy}>
              Import mirrors
            </button>
            <button type="button" className={smallButton} onClick={() => void stop()} disabled={busy}>
              Stop
            </button>
        </>
      );
      break;
    case 'starting':
      body = <span>{forge.step}…</span>;
      break;
    case 'stopped':
      body = <span>Stopped. {START_MODE_LINE[forge.startMode]}</span>;
      actions = (
        <button type="button" className={smallButton} onClick={() => void start()} disabled={busy}>
          Start
        </button>
      );
      break;
    case 'error':
      body = (
        <span className="flex flex-col gap-1">
          <span className="text-destructive">{forge.message}</span>
          {forge.retryAt ? <span className="opacity-70">Retrying {relativeTime(forge.retryAt)}.</span> : null}
        </span>
      );
      actions = (
        <button type="button" className={smallButton} onClick={() => void start()} disabled={busy}>
          Start again
        </button>
      );
      break;
  }
  const failedImports = imported?.filter((r) => !r.ok) ?? [];
  return (
    <span className="flex flex-col gap-2">
      {body}
      {actions ? <span className="flex gap-2">{actions}</span> : null}
      {actionError ? (
        <span role="alert" className="text-destructive">
          {actionError}
        </span>
      ) : null}
      {imported ? (
        <span data-testid="forge-import-result">
          Imported {imported.length - failedImports.length} of {imported.length}.
          {failedImports.map((r) => (
            <span key={r.key} className="block opacity-80">
              {r.key}: {r.detail}
            </span>
          ))}
        </span>
      ) : null}
    </span>
  );
}

const APP_NAME: Record<string, string> = { studio: 'Midnyte Studio', git: 'Midnyte Git' };

/** Studio and Midnite Git share one scheduler; the mirror lease names which app runs it. */
function scheduler(owner: string | null): string {
  return owner === null ? 'Scheduler: no app is running it' : `Scheduled by ${APP_NAME[owner] ?? owner}`;
}

/** Each registered runner, with Remove behind the blast-radius confirm (Theme D's `removeRunner`). */
function RunnerList({ runners, onRemoved }: { runners: readonly ForgeHostRunner[]; onRemoved: () => void }) {
  const dialogs = useFrameChrome().useDialogs();
  return (
    <ul className="mt-1 flex flex-col gap-1" aria-label="Runners">
      {runners.map((runner) => (
        <li key={runner.id} className="flex items-center justify-between gap-2">
          <span>
            {runner.name} <span className="opacity-60">{runner.online ? (runner.busy ? 'running a job' : 'online') : 'offline'}</span>
          </span>
          <button
            type="button"
            aria-label={`Remove the runner ${runner.name}`}
            title="Remove this runner"
            onClick={() => removeRunnerWithConfirm(dialogs, { id: runner.id, name: runner.name, ...runnerJobCounts(runner) }, onRemoved)}
            className="rounded p-1 text-destructive hover:bg-destructive/10"
          >
            <LuTrash2 aria-hidden className="h-3.5 w-3.5" />
          </button>
        </li>
      ))}
    </ul>
  );
}

const STORAGE_LABEL: Record<StorageCategoryStatus['category'], string> = { mirrors: 'Mirrors', forge: 'Forge', lfs: 'LFS objects', runner: 'Runner' };

/** Theme J: one line per category — size, growth, what is free on its volume, or `volume offline`. */
function StorageCategories({ categories }: { categories: StorageCategoryStatus[] }) {
  return (
    <span className="flex flex-col gap-0.5" data-testid="storage-categories">
      {categories.map((c) => (
        <span key={c.category} className="block" data-testid={`storage-${c.category}`}>
          {STORAGE_LABEL[c.category]}:{' '}
          {!c.online ? (
            <span className="text-destructive">volume offline</span>
          ) : (
            <>
              {c.bytes === null ? 'nothing on disk yet' : `${c.truncated ? 'at least ' : ''}${formatBytes(c.bytes)}`}
              {c.growthBytes !== null && c.growthBytes !== 0 ? <span className="opacity-70"> ({c.growthBytes > 0 ? '+' : '−'}{formatBytes(Math.abs(c.growthBytes))} this week)</span> : null}
              {c.freeBytes !== null ? <span className={c.low ? 'text-destructive' : 'opacity-70'}> · {formatBytes(c.freeBytes)} free{c.low ? ', below the threshold' : ''}</span> : null}
            </>
          )}{' '}
          <span className="opacity-60">({c.path})</span>
        </span>
      ))}
    </span>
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
      {mirrors.scheduledBy !== undefined ? <span className="opacity-70">{scheduler(mirrors.scheduledBy)}</span> : null}
    </span>
  );
}

/** The restore drill's tile body (Theme G): cadence, last run, and each failing mirror with what failed. */
function DrillSummary({ drill, reload }: { drill: ForgeHostDrillStatus; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      unwrap(await forgeHostBridge()?.drillRun());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      reload();
    }
  };
  const failed = drill.results.filter((r) => !r.ok);
  return (
    <span className="flex flex-col gap-2">
      <span>
        {drill.lastRunAt === null
          ? 'Not run yet.'
          : failed.length === 0
            ? `Passed on all ${drill.results.length} mirror${drill.results.length === 1 ? '' : 's'}, ${relativeTime(drill.lastRunAt)}.`
            : `${failed.length} of ${drill.results.length} failed, ${relativeTime(drill.lastRunAt)}.`}
        <span className="block opacity-70">
          {drill.cadence === 'off' ? 'Scheduled drills are off.' : `Runs ${drill.cadence}${drill.nextDueAt ? `, next ${relativeTime(drill.nextDueAt)}` : ''}.`}
        </span>
      </span>
      {failed.map((r) => (
        <span key={r.key} className="text-destructive" data-testid="drill-failure">
          {r.key}: {r.problems.join('; ')}
        </span>
      ))}
      {error ? (
        <span role="alert" className="text-destructive">
          {error}
        </span>
      ) : null}
      <span>
        <button type="button" className={smallButton} onClick={() => void run()} disabled={busy || drill.running}>
          {busy || drill.running ? 'Running…' : 'Run drill now'}
        </button>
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
        <>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          <Tile title="Container runtime" icon={LuBox} testId="tile-runtime">
            <RuntimeSummary runtime={data.runtime} />
          </Tile>
          <Tile title="Forge" icon={LuServer} testId="tile-forge">
            <ForgeSummary forge={data.forge} runners={data.runners} reload={reload} />
          </Tile>
          <Tile title="Runners" icon={LuPlay} testId="tile-runners">
            {runnersText(data.runners)}
            {data.runners.state === 'online' || data.runners.state === 'offline' ? <RunnerList runners={data.runners.runners} onRemoved={reload} /> : null}
            {data.runnerSandbox ? <RunnerSandboxSummary sandbox={data.runnerSandbox} /> : null}
          </Tile>
          {data.hostRunner ? (
            <Tile title="macOS host runner" icon={LuLaptop} testId="tile-host-runner">
              <HostRunnerSummary host={data.hostRunner} />
            </Tile>
          ) : null}
          {data.exposure ? (
            <Tile title="Reachable from other machines" icon={LuGlobe} testId="tile-exposure">
              <ReachabilitySummary exposure={data.exposure} />
            </Tile>
          ) : null}
          <Tile title="Mirrors" icon={LuCopy} testId="tile-mirrors" onOpen={onView ? () => onView(FORGE_HOST_VIEWS.mirrors) : undefined}>
            <MirrorsSummary mirrors={data.mirrors} />
          </Tile>
          {data.drill ? (
            <Tile title="Restore drill" icon={LuShieldCheck} testId="tile-drill">
              <DrillSummary drill={data.drill} reload={reload} />
            </Tile>
          ) : null}
          <Tile title="Storage" icon={LuHardDrive} testId="tile-storage">
            {data.storage.paused ? (
              <span role="status" className="mb-1 block text-destructive" data-testid="storage-paused">
                Mirrors paused: {data.storage.paused}
              </span>
            ) : null}
            {data.storage.categories ? (
              <StorageCategories categories={data.storage.categories} />
            ) : (
              data.storage.roots.map((root) => (
                <span key={root.path} className="block">
                  {root.label}: {root.bytes === null ? 'nothing on disk yet' : `${root.truncated ? 'at least ' : ''}${formatBytes(root.bytes)}`} <span className="opacity-60">({root.path})</span>
                </span>
              ))
            )}
          </Tile>
          {data.lfs ? (
            <Tile title="Git LFS" icon={LuHardDrive} testId="tile-lfs">
              <LfsSummary lfs={data.lfs} />
            </Tile>
          ) : null}
        </div>
        <FailoverFlow status={data} reload={reload} />
        </>
      ) : loading && !error ? (
        <p className="text-sm opacity-70">Loading…</p>
      ) : null}
    </div>
  );
}
