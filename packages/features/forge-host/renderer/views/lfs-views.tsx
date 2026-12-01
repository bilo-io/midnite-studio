import { useState } from 'react';

import { formatBytes } from '@midnite/studio-frame';
import type { ForgeHostLfsLimits, ForgeHostLfsStatus } from '@midnite/studio-shared';

/** The dashboard tile's body: LFS bytes per mirrored repo, the caps in force, and a repo over its cap (Phase 119 Theme I). */
export function LfsSummary({ lfs }: { lfs: ForgeHostLfsStatus }) {
  return (
    <>
      <span className="block">
        {lfs.repos.length === 0
          ? 'No mirrored repo uses LFS yet.'
          : `${formatBytes(lfs.totalBytes)} across ${lfs.repos.length} repo${lfs.repos.length === 1 ? '' : 's'}`}
        {' · '}
        {lfs.maxRepoBytes === null
          ? 'no per-repo quota'
          : `per-repo cap ${formatBytes(lfs.maxRepoBytes)}`}
        {lfs.maxFileBytes === null ? '' : ` · per-file cap ${formatBytes(lfs.maxFileBytes)}`}
      </span>
      {lfs.repos.map((repo) => (
        <span key={repo.key} className={`block ${repo.overCap ? 'text-destructive' : ''}`}>
          {repo.key}: {formatBytes(repo.bytes)} in {repo.objects} object
          {repo.objects === 1 ? '' : 's'}
          {repo.overCap ? ' — over the cap' : ''}
        </span>
      ))}
    </>
  );
}

const GIB = 1024 ** 3;
const toGiB = (bytes: number | null | undefined): string =>
  bytes ? String(Math.round((bytes / GIB) * 100) / 100) : '';
const fromGiB = (text: string): number | null => {
  const n = Number(text);
  return text.trim() !== '' && Number.isFinite(n) && n > 0 ? Math.round(n * GIB) : null;
};

/** Settings ▸ Midnite Git ▸ Git LFS: optional caps in GiB. Empty means no cap, which is the default. */
export function LfsLimitsSection({
  limits,
  onSave,
  disabled,
}: {
  limits: ForgeHostLfsLimits | undefined;
  onSave: (next: ForgeHostLfsLimits) => void;
  disabled?: boolean;
}) {
  const [file, setFile] = useState(toGiB(limits?.maxFileBytes));
  const [repo, setRepo] = useState(toGiB(limits?.maxRepoBytes));
  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled} data-testid="git-settings-lfs">
      <legend className="mb-1 text-sm font-semibold">Git LFS limits</legend>
      <label className="flex items-center gap-2 text-sm">
        <span className="w-40">Per-file cap (GiB)</span>
        <input
          aria-label="Per-file cap in GiB"
          inputMode="decimal"
          placeholder="no cap"
          value={file}
          onChange={(e) => setFile(e.target.value)}
          className="w-28 rounded border border-border bg-transparent px-2 py-1"
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <span className="w-40">Per-repo cap (GiB)</span>
        <input
          aria-label="Per-repo cap in GiB"
          inputMode="decimal"
          placeholder="no cap"
          value={repo}
          onChange={(e) => setRepo(e.target.value)}
          className="w-28 rounded border border-border bg-transparent px-2 py-1"
        />
      </label>
      <button
        type="button"
        className="w-fit rounded border border-border px-3 py-1 text-sm hover:bg-accent"
        onClick={() => onSave({ maxFileBytes: fromGiB(file), maxRepoBytes: fromGiB(repo) })}
      >
        Save limits
      </button>
      <p className="text-xs opacity-70">
        No quota by default. A per-file cap applies when the forge next starts; a per-repo cap is
        checked before a repo's LFS content is pushed to the forge.
      </p>
    </fieldset>
  );
}
