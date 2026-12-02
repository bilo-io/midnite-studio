import type { GameLevelHistoryCommit, LevelDiff, LevelNotes, LevelPin } from '@midnite/studio-shared';
import { useState } from 'react';
import { LuCheck, LuHistory, LuMessageSquare, LuTrash2, LuUndo2, LuX } from 'react-icons/lu';

import { copyCandidates } from './level-history-model';

/**
 * The editor's bottom panel (Phase 145 Themes C and D): the History tab (commits that touched this level; picking one
 * overlays its diff on the open level, "Open this version" shows it read-only, "Copy selection to current" brings
 * chosen objects back) and the Pins tab (comment pins). Presentational: the editor owns the state and the hooks.
 */
export type LevelBottomTab = 'history' | 'pins';

export type LevelHistoryPanelProps = {
  tab: LevelBottomTab;
  onTab: (tab: LevelBottomTab) => void;
  onClose: () => void;
  history: {
    commits: readonly GameLevelHistoryCommit[] | undefined;
    loading: boolean;
    error: string | null;
    sha: string | null;
    onSelect: (sha: string | null) => void;
    /** The diff of the picked commit against the open level, once loaded. */
    diff: LevelDiff | null;
    viewing: boolean;
    onView: (on: boolean) => void;
    onCopy: (ids: readonly number[]) => void;
    /** The open level cannot take pasted objects (read-only, or no object layer). */
    copyDisabled: boolean;
  };
  pins: {
    notes: LevelNotes;
    showResolved: boolean;
    onShowResolved: (on: boolean) => void;
    onAdd: (text: string) => void;
    anchorLabel: string | null;
    onResolve: (id: string, resolved: boolean) => void;
    onRemove: (id: string) => void;
    onFrame: (pin: LevelPin) => void;
    disabled: boolean;
  };
};

const when = (iso: string): string => (Number.isNaN(Date.parse(iso)) ? iso : new Date(iso).toLocaleString());

function HistoryTab({ h }: { h: LevelHistoryPanelProps['history'] }) {
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const candidates = h.diff ? copyCandidates(h.diff) : [];
  const toggle = (id: number) => setPicked((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  return (
    <div className="flex min-h-0 flex-1" data-testid="level-history">
      <ul className="w-72 shrink-0 overflow-y-auto border-r border-border" aria-label="Commits that touched this level">
        {h.loading ? <li className="p-2 text-muted-foreground">Reading history…</li> : null}
        {h.error ? <li className="p-2 text-destructive">{h.error}</li> : null}
        {h.commits && h.commits.length === 0 ? <li className="p-2 text-muted-foreground" data-testid="level-history-empty">No history yet. Saving the level commits it.</li> : null}
        {(h.commits ?? []).map((c) => (
          <li key={c.sha}>
            <button
              type="button"
              aria-pressed={h.sha === c.sha}
              onClick={() => h.onSelect(h.sha === c.sha ? null : c.sha)}
              className={`flex w-full flex-col items-start px-2 py-1 text-left hover:bg-accent ${h.sha === c.sha ? 'bg-accent' : ''}`}
            >
              <span className="w-full truncate text-foreground">{c.subject}</span>
              <span className="text-muted-foreground">{c.author} · {when(c.date)} · {c.sha.slice(0, 7)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="min-w-0 flex-1 overflow-y-auto p-2">
        {h.sha === null ? <p className="text-muted-foreground">Pick a commit to overlay what changed since it.</p> : null}
        {h.sha !== null && !h.diff ? <p className="text-muted-foreground">Reading that version…</p> : null}
        {h.diff ? (
          <>
            <p className="mb-1 text-foreground" data-testid="level-history-summary">{h.diff.summary || 'No difference.'}</p>
            <p className="mb-2 text-muted-foreground">Green added, red dashed removed, amber with an arrow moved, blue changed, since that commit.</p>
            <div className="mb-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => h.onView(!h.viewing)} data-testid="level-history-view" className="rounded border border-border px-2 py-1 hover:bg-accent">
                {h.viewing ? 'Back to the current level' : 'Open this version read-only'}
              </button>
              <button
                type="button"
                disabled={h.copyDisabled || picked.size === 0}
                onClick={() => {
                  h.onCopy([...picked]);
                  setPicked(new Set());
                }}
                data-testid="level-history-copy"
                className="rounded border border-border px-2 py-1 hover:bg-accent disabled:opacity-40"
              >
                Copy selection to current
              </button>
            </div>
            {candidates.length > 0 ? (
              <ul aria-label="Objects that can be copied back">
                {candidates.map((c) => (
                  <li key={c.id}>
                    <label className="flex items-center gap-2 py-0.5">
                      <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
                      <span className="text-foreground">{c.label}</span>
                      <span className="text-muted-foreground">{c.kind}</span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

function PinsTab({ p }: { p: LevelHistoryPanelProps['pins'] }) {
  const [text, setText] = useState('');
  const shown = p.showResolved ? p.notes.pins : p.notes.pins.filter((x) => x.resolved !== true);
  const hiddenCount = p.notes.pins.length - shown.length;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-2" data-testid="level-pins">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() === '' || p.disabled) return;
          p.onAdd(text.trim());
          setText('');
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={p.anchorLabel ? `Note on ${p.anchorLabel}` : 'Note at the pointer'}
          aria-label="Pin text"
          className="min-w-0 flex-1 rounded border border-border bg-transparent px-2 py-1"
        />
        <button type="submit" disabled={p.disabled || text.trim() === ''} className="rounded border border-border px-2 py-1 hover:bg-accent disabled:opacity-40">Add pin</button>
        <label className="flex items-center gap-1 text-muted-foreground">
          <input type="checkbox" checked={p.showResolved} onChange={(e) => p.onShowResolved(e.target.checked)} />
          Show resolved{hiddenCount > 0 ? ` (${hiddenCount} hidden)` : ''}
        </label>
      </form>
      <ul className="min-h-0 flex-1 overflow-y-auto" aria-label="Pins">
        {shown.length === 0 ? <li className="text-muted-foreground">No pins.</li> : null}
        {shown.map((pin) => (
          <li key={pin.id} className="flex items-start gap-2 py-0.5" data-testid="level-pin-row">
            <button type="button" onClick={() => p.onFrame(pin)} className={`min-w-0 flex-1 text-left hover:text-foreground ${pin.resolved ? 'text-muted-foreground line-through' : 'text-foreground'}`}>
              <span className="block truncate">{pin.text}</span>
              <span className="text-muted-foreground">{pin.author} · {when(pin.createdAt)}</span>
            </button>
            <button type="button" aria-label={pin.resolved ? 'Reopen pin' : 'Resolve pin'} title={pin.resolved ? 'Reopen' : 'Resolve'} disabled={p.disabled} onClick={() => p.onResolve(pin.id, pin.resolved !== true)} className="rounded p-1 hover:bg-accent disabled:opacity-40">
              {pin.resolved ? <LuUndo2 aria-hidden className="h-3.5 w-3.5" /> : <LuCheck aria-hidden className="h-3.5 w-3.5" />}
            </button>
            <button type="button" aria-label="Delete pin" title="Delete" disabled={p.disabled} onClick={() => p.onRemove(pin.id)} className="rounded p-1 hover:bg-accent disabled:opacity-40">
              <LuTrash2 aria-hidden className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LevelHistoryPanel(props: LevelHistoryPanelProps) {
  const tabs: ReadonlyArray<{ id: LevelBottomTab; label: string; icon: typeof LuHistory }> = [
    { id: 'history', label: 'History', icon: LuHistory },
    { id: 'pins', label: 'Pins', icon: LuMessageSquare },
  ];
  return (
    <section className="flex h-56 shrink-0 flex-col border-t border-border text-xs" aria-label="Level history and pins" data-testid="level-bottom-panel">
      <div role="tablist" className="flex shrink-0 items-center gap-1 border-b border-border px-2 py-1">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={props.tab === id}
            onClick={() => props.onTab(id)}
            className={`flex items-center gap-1 rounded px-1.5 py-0.5 ${props.tab === id ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
          >
            <Icon aria-hidden className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
        <button type="button" aria-label="Close panel" onClick={props.onClose} className="ml-auto rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
          <LuX aria-hidden className="h-3.5 w-3.5" />
        </button>
      </div>
      {props.tab === 'history' ? <HistoryTab h={props.history} /> : <PinsTab p={props.pins} />}
    </section>
  );
}
