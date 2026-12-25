/**
 * Per-country breakdown drawer for the Global Cyberattack Map:
 * - Country metadata (continent, hemispheres, political blocs)
 * - Per-date country mini sparkline (click pins UTC day globally)
 * - Category & threat-group summary chips
 * - Sanitized, attributed incident list with strictly `https://`-only links
 * - Inline personal analyst note editor (persisted in `useCyberGlobeNotesStore`)
 */

import { useState } from 'react';
import {
  LuExternalLink,
  LuPin,
  LuPlus,
  LuShieldAlert,
  LuTrash2,
  LuX,
} from 'react-icons/lu';
import { bridge } from '@midnite/studio-frame';
import type { CountryMeta } from '@midnite/studio-frame/globe';
import type { CyberIncidentCategory } from '@midnite/studio-shared';

import {
  CATEGORY_LABELS,
  formatUtcDayShort,
  isSafeHttpsUrl,
  type CountryAttackStats,
} from './cyber-globe-derive';
import { MAX_NOTE_LENGTH, useCyberGlobeNotesStore } from './cyber-globe-store';

export type CyberGlobeDrawerProps = {
  country: CountryMeta;
  continentLabel: string;
  hemisphereSummary: string;
  blocLabels: readonly string[];
  stats: CountryAttackStats | null;
  pinnedDate: string | null;
  onPinDate: (date: string | null) => void;
  onClose: () => void;
};

export function CyberGlobeDrawer({
  country,
  continentLabel,
  hemisphereSummary,
  blocLabels,
  stats,
  pinnedDate,
  onPinDate,
  onClose,
}: CyberGlobeDrawerProps) {
  const notes = useCyberGlobeNotesStore((s) => s.notes);
  const addNote = useCyberGlobeNotesStore((s) => s.addNote);
  const deleteNote = useCyberGlobeNotesStore((s) => s.deleteNote);

  const [addingNote, setAddingNote] = useState(false);
  const [draft, setDraft] = useState('');

  const countryNotes = notes.filter((n) => n.countryIso2 === country.iso2);
  const incidents = stats?.incidents ?? [];
  const maxDay = Math.max(1, ...(stats?.byDate.map((b) => b.count) ?? [1]));

  const handleSaveNote = () => {
    if (!draft.trim()) return;
    addNote(country.iso2, draft);
    setDraft('');
    setAddingNote(false);
  };

  return (
    <div
      data-globe-interactive
      data-testid="cyber-country-drawer"
      className="flex h-full flex-col gap-2.5 p-3 text-xs text-foreground"
    >
      {/* Country Header */}
      <div className="flex items-start justify-between gap-2 border-b border-border/70 pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h3 className="truncate text-sm font-semibold">{country.name}</h3>
            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              {country.iso2}
            </span>
          </div>
          <p className="mt-0.5 text-[10px] text-muted-foreground">
            {continentLabel} · {hemisphereSummary}
            {country.isDisputed ? ' · Disputed' : ''}
          </p>
          {blocLabels.length > 0 ? (
            <div className="mt-1 flex flex-wrap gap-1">
              {blocLabels.map((label) => (
                <span
                  key={label}
                  className="rounded border border-border/60 bg-muted/50 px-1 py-px text-[9px] font-medium text-muted-foreground"
                >
                  {label}
                </span>
              ))}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          aria-label="Close country breakdown"
          onClick={onClose}
          className="rounded p-1 text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground"
        >
          <LuX className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Incident total + Note trigger */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <LuShieldAlert
            aria-hidden
            className={`h-4 w-4 ${incidents.length > 0 ? 'text-rose-500' : 'text-muted-foreground'}`}
          />
          <span className="font-semibold tabular-nums">
            {incidents.length} {incidents.length === 1 ? 'incident' : 'incidents'}
          </span>
          {pinnedDate ? (
            <span className="text-[10px] text-muted-foreground">
              on {formatUtcDayShort(pinnedDate)}
            </span>
          ) : null}
        </div>

        <button
          type="button"
          data-testid="cyber-add-note-button"
          onClick={() => setAddingNote((v) => !v)}
          className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-foreground transition-colors duration-150 hover:bg-accent"
        >
          <LuPlus aria-hidden className="h-3 w-3" />
          <span>Note</span>
        </button>
      </div>

      {/* User note composer */}
      {addingNote ? (
        <div className="space-y-1.5 rounded-md border border-primary/50 bg-muted/40 p-2">
          <textarea
            rows={2}
            maxLength={MAX_NOTE_LENGTH}
            value={draft}
            aria-label={`Analyst note for ${country.name}`}
            data-testid="cyber-note-input"
            placeholder="Pin an analyst note onto this country…"
            onChange={(e) => setDraft(e.target.value)}
            className="w-full resize-none rounded border border-border bg-background p-1.5 text-[11px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          <div className="flex items-center justify-between">
            <span className="text-[10px] tabular-nums text-muted-foreground">
              {draft.length}/{MAX_NOTE_LENGTH}
            </span>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => {
                  setAddingNote(false);
                  setDraft('');
                }}
                className="rounded px-2 py-0.5 text-[10px] text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="cyber-note-save"
                disabled={!draft.trim()}
                onClick={handleSaveNote}
                className="rounded bg-primary px-2 py-0.5 text-[10px] font-medium text-primary-foreground disabled:opacity-40"
              >
                Save note
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Pinned user notes for this country */}
      {countryNotes.length > 0 ? (
        <div className="space-y-1">
          {countryNotes.map((note) => (
            <div
              key={note.id}
              data-testid="cyber-user-note"
              className="flex items-start justify-between gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2 py-1 text-[11px]"
            >
              <div className="flex min-w-0 items-start gap-1.5">
                <LuPin aria-hidden className="mt-0.5 h-3 w-3 shrink-0 text-primary" />
                <span className="break-words">{note.text}</span>
              </div>
              <button
                type="button"
                aria-label="Delete note"
                onClick={() => deleteNote(note.id)}
                className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-destructive"
              >
                <LuTrash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {/* Per-date country mini sparkline */}
      {stats && stats.byDate.length > 0 ? (
        <div>
          <div className="mb-1 text-[10px] font-medium text-muted-foreground">
            Daily activity (click to pin day)
          </div>
          <div className="flex h-6 items-end gap-[2px] rounded bg-muted/40 px-1 py-1">
            {stats.byDate.map((bucket) => {
              const pct = bucket.count === 0 ? 12 : Math.max(25, Math.round((bucket.count / maxDay) * 100));
              const isPinned = pinnedDate === bucket.date;
              return (
                <button
                  key={bucket.date}
                  type="button"
                  title={`${bucket.label}: ${bucket.count}`}
                  aria-label={`${country.name} ${bucket.label}: ${bucket.count}`}
                  onClick={() => onPinDate(isPinned ? null : bucket.date)}
                  className="flex h-full min-w-0 flex-1 items-end"
                >
                  <span
                    style={{ height: `${pct}%` }}
                    className={`block w-full rounded-t-[2px] ${
                      isPinned
                        ? 'bg-rose-500 ring-1 ring-primary'
                        : bucket.count > 0
                          ? 'bg-amber-500/85 hover:bg-amber-400'
                          : 'bg-muted-foreground/20'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Category & Threat Group summary chips */}
      {stats && (Object.keys(stats.categories).length > 0 || stats.threatGroups.length > 0) ? (
        <div className="flex flex-wrap gap-1">
          {(Object.entries(stats.categories) as [CyberIncidentCategory, number][])
            .sort((a, b) => b[1] - a[1])
            .map(([cat, count]) => (
              <span
                key={cat}
                className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-foreground"
              >
                {CATEGORY_LABELS[cat]} · {count}
              </span>
            ))}
          {stats.threatGroups.slice(0, 4).map((g) => (
            <span
              key={g.name}
              className="rounded-full border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-700 dark:text-rose-300"
            >
              {g.name} ({g.count})
            </span>
          ))}
        </div>
      ) : null}

      {/* Attributed incident list */}
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
        {incidents.length === 0 ? (
          <p className="py-4 text-center text-[11px] text-muted-foreground">
            No reported cyberattacks for {country.name} in this period.
          </p>
        ) : (
          incidents.slice(0, 40).map((inc) => {
            const safeUrl = isSafeHttpsUrl(inc.url) ? inc.url : null;
            return (
              <article
                key={inc.id}
                data-testid="cyber-incident-row"
                className="rounded-md border border-border/70 bg-background/70 p-2"
              >
                <div className="flex items-start justify-between gap-1.5">
                  <p className="font-medium leading-snug text-foreground">{inc.title}</p>
                  {safeUrl ? (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open source article: ${inc.title}`}
                      onClick={(event) => {
                        const openExternal = bridge()?.shell?.openExternal;
                        if (openExternal) {
                          event.preventDefault();
                          void openExternal({ url: safeUrl });
                        }
                      }}
                      className="shrink-0 rounded p-0.5 text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-primary"
                    >
                      <LuExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </div>
                {inc.summary ? (
                  <p className="mt-1 line-clamp-2 text-[10px] text-muted-foreground">{inc.summary}</p>
                ) : null}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[9px] text-muted-foreground">
                  <span className="font-mono">{formatUtcDayShort(inc.date)}</span>
                  <span className="rounded bg-muted px-1 py-px font-medium text-foreground/80">
                    {CATEGORY_LABELS[inc.category]}
                  </span>
                  <span className="rounded bg-muted/70 px-1 py-px">{inc.sourceName}</span>
                  {inc.threatGroup ? (
                    <span className="font-medium text-rose-600 dark:text-rose-400">
                      {inc.threatGroup}
                    </span>
                  ) : null}
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
