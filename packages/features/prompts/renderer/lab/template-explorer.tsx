import { useMemo, useState } from 'react';
import { LuFileText, LuFolderGit2, LuLibrary, LuPlus } from 'react-icons/lu';

import { ExplorerSearch } from '@midnite/studio-frame';
import type { PromptTemplateEntry, PromptTemplateProblem, PromptTemplateScope } from '@midnite/studio-shared';

import { draftKey } from './draft';

/**
 * The template explorer (Phase 110 Theme D): the active repository's `.midnite/prompts/` and the user library,
 * filtered by title, id, tag or description, with "New" for each place a template can live.
 */
export function TemplateExplorer({
  entries,
  problems,
  repoId,
  repoName,
  selectedKey,
  onSelect,
  onNew,
  loading,
}: {
  entries: readonly PromptTemplateEntry[];
  problems: readonly PromptTemplateProblem[];
  repoId: string | null;
  repoName: string | null;
  selectedKey: string | null;
  onSelect: (entry: PromptTemplateEntry) => void;
  onNew: (scope: PromptTemplateScope) => void;
  loading: boolean;
}) {
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(({ template: t }) =>
      [t.title, t.id, t.description, ...t.tags].some((field) => field.toLowerCase().includes(q)),
    );
  }, [entries, query]);

  const groups: { scope: PromptTemplateScope; title: string; icon: typeof LuLibrary; items: PromptTemplateEntry[] }[] = [
    ...(repoId ? [{ scope: 'repo' as const, title: repoName ?? 'Repository', icon: LuFolderGit2, items: filtered.filter((e) => e.scope === 'repo') }] : []),
    { scope: 'user', title: 'My library', icon: LuLibrary, items: filtered.filter((e) => e.scope === 'user') },
  ];

  return (
    <nav aria-label="Prompt templates" className="flex min-h-0 flex-1 flex-col gap-2 p-2">
      {/* A row, so the search's `flex-1` widens it instead of stretching it down the column. */}
      <div className="flex shrink-0">
        <ExplorerSearch value={query} onChange={setQuery} placeholder="Filter templates" ariaLabel="Filter templates" clearLabel="Clear filter" />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {groups.map((group) => (
          <section key={group.scope} aria-label={group.title} className="mb-3">
            <div className="flex items-center justify-between gap-1 px-1 py-1">
              <h3 className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                <group.icon aria-hidden className="shrink-0" />
                <span className="truncate">{group.title}</span>
              </h3>
              <button
                type="button"
                aria-label={group.scope === 'repo' ? 'New template in this repository' : 'New template in my library'}
                title={group.scope === 'repo' ? 'New template in .midnite/prompts/' : 'New template in my library'}
                className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                onClick={() => onNew(group.scope)}
              >
                <LuPlus aria-hidden />
              </button>
            </div>
            {group.items.length === 0 ? (
              <p className="px-2 text-[11px] text-muted-foreground">{loading ? 'Loading…' : query ? 'No match.' : 'None yet.'}</p>
            ) : (
              <ul>
                {group.items.map((entry) => {
                  const key = draftKey(entry.scope, repoId, entry.template.id);
                  const selected = key === selectedKey;
                  return (
                    <li key={key}>
                      <button
                        type="button"
                        aria-current={selected ? 'true' : undefined}
                        className={`flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left ${selected ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60'}`}
                        onClick={() => onSelect(entry)}
                      >
                        <LuFileText aria-hidden className="mt-0.5 shrink-0 text-muted-foreground" />
                        <span className="min-w-0">
                          <span className="block truncate text-xs">{entry.template.title}</span>
                          <span className="block truncate font-mono text-[10px] text-muted-foreground">{entry.template.id}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ))}
        {!repoId ? <p className="px-2 text-[11px] text-muted-foreground">Select a repository to see and save its shared templates.</p> : null}
        {problems.length > 0 ? (
          <section aria-label="Unreadable templates" className="mt-2 rounded-md border border-destructive/40 p-2 text-[11px]">
            <p className="font-medium text-destructive">Could not read {problems.length === 1 ? 'one file' : `${problems.length} files`}</p>
            <ul className="mt-1 flex flex-col gap-0.5 text-muted-foreground">
              {problems.map((p) => (
                <li key={`${p.scope}:${p.file}`}>
                  <code className="font-mono">{p.file}</code>: {p.message}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </nav>
  );
}
