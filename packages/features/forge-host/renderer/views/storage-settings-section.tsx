import { useState } from 'react';

import { formatBytes, useFrameChrome } from '@midnite/studio-frame';
import type { ForgeHostSettings, StorageVolumeInfo } from '@midnite/studio-shared';

import { confirmStorageMove } from '../confirms';
import { forgeHostBridge, unwrap } from '../data/use-forge-host';

const GB = 1024 ** 3;
/** The space-watch thresholds offered (Theme J.5); `null` is off, the default. */
export const STORAGE_THRESHOLDS: ReadonlyArray<number | null> = [null, 5 * GB, 10 * GB, 25 * GB, 50 * GB];

function VolumeReport({ info }: { info: StorageVolumeInfo }) {
  const facts = [
    info.fileSystem,
    info.freeBytes !== null ? `${formatBytes(info.freeBytes)} free${info.totalBytes !== null ? ` of ${formatBytes(info.totalBytes)}` : ''}` : null,
    info.internal === true ? 'internal' : info.internal === false || info.removable ? 'external' : null,
    info.network ? 'network share' : null,
  ].filter((f): f is string => !!f);
  return (
    <div className="flex flex-col gap-1 rounded-md border p-2 text-xs" data-testid="storage-volume-report">
      <span>
        {info.online ? (info.mountPoint ?? info.checkedPath) : 'Not mounted'}
        {facts.length > 0 ? ` · ${facts.join(' · ')}` : ''}
      </span>
      {info.refused ? (
        <span role="alert" className="text-destructive">
          {info.refused}
        </span>
      ) : null}
      {info.warnings.map((w) => (
        <span key={w} className="opacity-80">
          {w}
        </span>
      ))}
    </div>
  );
}

/**
 * Settings ▸ Midnite Git ▸ Storage (Phase 119 Theme J): where the data lives now, a volume check for a folder
 * you are thinking of moving it to, and the space-watch threshold. The root itself changes only through a
 * verified move, never by saving a different path here.
 */
export function StorageSettingsSection({
  draft,
  saving,
  onSave,
  onMoved,
}: {
  draft: ForgeHostSettings;
  saving: boolean;
  onSave: (next: ForgeHostSettings) => Promise<void>;
  /** After a move: re-read settings (the root changed on disk, not through a save). */
  onMoved?: () => void;
}) {
  const dialogs = useFrameChrome().useDialogs();
  const [moved, setMoved] = useState<string | null>(null);
  const [folder, setFolder] = useState('');
  const [info, setInfo] = useState<StorageVolumeInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const storage = draft.storage;
  const threshold = storage?.minFreeBytes ?? null;

  const check = async (): Promise<void> => {
    setChecking(true);
    setCheckError(null);
    setInfo(null);
    try {
      setInfo(unwrap(await forgeHostBridge()?.storageInspect({ path: folder.trim() })));
    } catch (e) {
      setCheckError(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  };

  const chooseThreshold = (bytes: number | null): Promise<void> => {
    const { minFreeBytes: _old, ...rest } = storage ?? {};
    const next = bytes === null ? rest : { ...rest, minFreeBytes: bytes };
    return onSave({ ...draft, ...(Object.keys(next).length > 0 ? { storage: next } : { storage: undefined }) });
  };

  return (
    <fieldset className="flex flex-col gap-2" disabled={saving} data-testid="storage-settings">
      <legend className="mb-1 text-sm font-semibold">Storage</legend>
      <p className="text-sm">
        Root: <code>{storage?.root ?? '~/Midnite/Git'}</code>
        {storage?.root ? null : <span className="opacity-70"> (the default)</span>}
      </p>
      {storage?.volumes && Object.keys(storage.volumes).length > 0 ? (
        <ul className="text-xs opacity-80">
          {Object.entries(storage.volumes).map(([category, path]) => (
            <li key={category}>
              {category} on its own folder: <code>{path}</code>
            </li>
          ))}
        </ul>
      ) : null}
      <label className="flex flex-col gap-1 text-sm">
        <span>Check a drive or folder</span>
        <span className="flex gap-2">
          <input
            type="text"
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            placeholder="/Volumes/External/Midnite Git"
            className="flex-1 rounded-md border bg-transparent px-2 py-1"
            aria-label="Folder to check"
          />
          <button type="button" className="rounded-md border px-2 py-1" disabled={checking || folder.trim() === ''} onClick={() => void check()}>
            {checking ? 'Checking…' : 'Check'}
          </button>
        </span>
      </label>
      {checkError ? (
        <p role="alert" className="text-xs text-destructive">
          {checkError}
        </p>
      ) : null}
      {info ? <VolumeReport info={info} /> : null}
      {info && info.online && !info.refused ? (
        <button
          type="button"
          className="self-start rounded-md border px-2 py-1 text-sm"
          onClick={() =>
            confirmStorageMove(dialogs, info.path, (result) => {
              setMoved(`Moved ${result.files} files to ${result.to}. The old copy is still at ${result.oldCopy}; delete it when you are ready.`);
              onMoved?.();
            })
          }
        >
          Move data here…
        </button>
      ) : null}
      {moved ? (
        <p role="status" className="text-xs" data-testid="storage-moved">
          {moved}
        </p>
      ) : null}
      {storage?.moving ? (
        <p role="status" className="text-xs text-destructive">
          A move to <code>{storage.moving.to}</code> is in progress; mirrors and the forge are paused.{' '}
          <button
            type="button"
            className="underline"
            onClick={() =>
              void (async () => {
                try {
                  unwrap(await forgeHostBridge()?.storageMoveClear());
                  onMoved?.();
                } catch (e) {
                  dialogs.notify({ title: 'Couldn’t clear the move', body: e instanceof Error ? e.message : String(e) });
                }
              })()
            }
          >
            Clear an interrupted move
          </button>
        </p>
      ) : null}
      <p className="text-xs opacity-70">
        If the drive is unplugged, mirrors pause and the forge stops; nothing is written to this Mac's disk instead.
      </p>
      <span className="mt-2 text-sm">Pause when free space falls below</span>
      <span className="flex flex-wrap gap-3 text-sm">
        {STORAGE_THRESHOLDS.map((bytes) => (
          <label key={bytes ?? 'off'} className="flex cursor-pointer items-center gap-1">
            <input type="radio" name="storage-threshold" checked={threshold === bytes} onChange={() => void chooseThreshold(bytes)} />
            {bytes === null ? 'Never' : formatBytes(bytes)}
          </label>
        ))}
      </span>
      <p className="text-xs opacity-70">Below it, mirror refreshes pause and imports to the forge (LFS uploads among them) are refused, and the dashboard says so.</p>
    </fieldset>
  );
}
