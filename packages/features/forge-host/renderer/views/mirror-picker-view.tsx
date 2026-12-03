import { useEffect, useMemo, useState } from 'react';
import { LuLock, LuPlus, LuTrash2 } from 'react-icons/lu';

import { useFrameChrome } from '@midnite/studio-frame';
import { FORGE_HOST_MIRROR_INTERVALS, type ForgeHostMirrorInterval, type ForgeHostPickerRow } from '@midnite/studio-shared';

import { confirmDeleteMirror } from '../confirms';
import { forgeHostBridge, unwrap, useForgeHostRead } from '../data/use-forge-host';
import { relativeTime } from './relative-time';

const readPicker = (b: Parameters<Parameters<typeof useForgeHostRead>[0]>[0]) => b?.picker();

const SOURCE_LABEL: Record<ForgeHostPickerRow['source'], string> = {
  open: 'Open in Midnite',
  added: 'Added by URL',
  reachable: 'From your accounts',
};

const selectionKey = (rows: readonly ForgeHostPickerRow[]): string =>
  rows
    .filter((r) => r.selected)
    .map((r) => r.key)
    .sort()
    .join('\n');

/**
 * Theme A's mirror picker, as a view (Phase 119 Theme C): the headless `buildPickerRows` model from main,
 * toggled here, saved back to `mirrors.json` in one `saveSelection`. Add-by-URL is parsed by main (the same
 * guards as the mirror layout) and only joins the file on Save. De-selecting a repo stops its refreshes and
 * keeps the mirror on disk, so it needs no confirm; a row with a mirror on disk also offers Delete, which
 * goes through the blast-radius confirm (its refs) and moves the mirror to the Trash.
 */
export function MirrorPickerView() {
  const { data, error, loading, reload } = useForgeHostRead(readPicker);
  const dialogs = useFrameChrome().useDialogs();
  const [rows, setRows] = useState<ForgeHostPickerRow[]>([]);
  const [refresh, setRefresh] = useState<ForgeHostMirrorInterval>('daily');
  const [url, setUrl] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data === null) return;
    setRows(data.rows);
    setRefresh(data.interval);
  }, [data]);

  const dirty = useMemo(
    () => data !== null && (selectionKey(rows) !== selectionKey(data.rows) || refresh !== data.interval),
    [data, rows, refresh],
  );
  const selected = rows.filter((r) => r.selected).length;

  const toggle = (key: string) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, selected: !r.selected } : r)));

  const add = async () => {
    setUrlError(null);
    try {
      const parsed = unwrap(await forgeHostBridge()?.parseUrl({ url }));
      if (parsed.row === null) return setUrlError(parsed.reason ?? "not a repository URL");
      const row = parsed.row;
      setRows((rs) => (rs.some((r) => r.key === row.key) ? rs.map((r) => (r.key === row.key ? { ...r, selected: true } : r)) : [...rs, row]));
      setUrl('');
    } catch (e) {
      setUrlError(e instanceof Error ? e.message : String(e));
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const repos = rows.filter((r) => r.selected).map(({ host, owner, repo, url: u }) => ({ host, owner, repo, url: u }));
      unwrap(await forgeHostBridge()?.saveSelection({ repos, interval: refresh }));
      reload();
    } catch (e) {
      dialogs.notify({ title: 'Couldn’t save the selection', body: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full flex-col gap-4 overflow-auto p-6" data-testid="git-mirror-picker">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Mirrors</h2>
          {data ? <p className="text-xs opacity-70">Bare mirrors and their forge metadata go to {data.root}.</p> : null}
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2 text-xs">
            Refresh
            <select
              aria-label="Refresh interval"
              value={refresh}
              onChange={(e) => setRefresh(e.target.value as ForgeHostMirrorInterval)}
              className="rounded-md border border-input bg-background px-1.5 py-1 text-xs"
            >
              {FORGE_HOST_MIRROR_INTERVALS.map((i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={() => void save()}
            className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-40"
          >
            Save ({selected})
          </button>
        </div>
      </header>

      <form
        className="flex flex-col gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (url.trim() !== '') void add();
        }}
      >
        <div className="flex gap-2">
          <input
            aria-label="Repository URL"
            placeholder="https://github.com/owner/repo or git@host:owner/repo.git"
            value={url}
            maxLength={2048}
            onChange={(e) => setUrl(e.target.value)}
            className="flex-1 rounded-md border border-input bg-background px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-ring"
          />
          <button type="submit" disabled={url.trim() === ''} className="flex items-center gap-1 rounded px-3 py-1.5 text-xs hover:bg-accent disabled:opacity-40">
            <LuPlus aria-hidden className="h-3.5 w-3.5" /> Add
          </button>
        </div>
        {urlError ? (
          <p role="alert" className="text-xs text-destructive">
            {urlError}
          </p>
        ) : null}
      </form>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {loading && data === null && !error ? <p className="text-sm opacity-70">Loading…</p> : null}
      {data !== null && rows.length === 0 ? (
        <p className="text-sm opacity-70">No repos to offer yet. Add one by URL above.</p>
      ) : null}

      <ul className="flex flex-col divide-y divide-border rounded-lg border border-border" aria-label="Repositories">
        {rows.map((row) => (
          <li key={row.key} className="flex items-center gap-3 px-3 py-2 text-xs">
            <input type="checkbox" id={`mirror-${row.key}`} checked={row.selected} onChange={() => toggle(row.key)} />
            <label htmlFor={`mirror-${row.key}`} className="flex flex-1 items-center gap-2">
              <span className="font-medium">{row.key}</span>
              {row.private ? <LuLock aria-label="private" className="h-3 w-3 opacity-60" /> : null}
            </label>
            {row.state ? (
              <span data-testid={`mirror-state-${row.key}`} title={row.state.reason} className={row.state.status === 'ok' ? 'opacity-70' : row.state.status === 'degraded' ? 'text-amber-600' : 'text-destructive'}>
                {row.state.status} · {relativeTime(row.state.at)}
              </span>
            ) : row.selected ? (
              <span className="opacity-50">not refreshed yet</span>
            ) : null}
            <span className="opacity-60">{SOURCE_LABEL[row.source]}</span>
            {row.onDisk ? (
              <button
                type="button"
                aria-label={`Delete the mirror of ${row.key}`}
                title="Delete this mirror"
                onClick={() => confirmDeleteMirror(dialogs, row.key, reload)}
                className="rounded p-1 text-destructive hover:bg-destructive/10"
              >
                <LuTrash2 aria-hidden className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
