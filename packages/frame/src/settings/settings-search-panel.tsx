import { forwardRef, useEffect, useMemo, useState, type KeyboardEvent } from 'react';

import { LuSearch, LuX } from 'react-icons/lu';

import type { SettingsPageDef, SettingsPageKey } from './settings-pages';
import {
  highlightSegments,
  searchSettings,
  type SettingsSearchEntry,
  type SettingsSearchHit,
} from './settings-search';

/**
 * The settings sidebar's search box and its results (macOS System Settings style): while a query is
 * active the page list is replaced by the pages that match, each with its matching sections and
 * controls beneath it, every matched run marked. Arrow keys move through the rows, Enter opens one,
 * Esc clears the query. Matching is `settings-search.ts`; this file only draws it.
 */

/** Rows shown under one page before the rest are summarised. */
const ENTRIES_PER_PAGE = 6;

export function Highlight({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightSegments(text, query).map((segment, index) =>
        segment.match ? (
          <mark
            key={index}
            data-settings-search-mark
            className="rounded-sm bg-primary/25 text-inherit"
          >
            {segment.text}
          </mark>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  );
}

export const SettingsSearchInput = forwardRef<
  HTMLInputElement,
  {
    value: string;
    onChange: (value: string) => void;
    onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
    activeDescendant?: string;
    /** The listbox's id, while one is rendered. */
    controls?: string;
  }
>(function SettingsSearchInput({ value, onChange, onKeyDown, activeDescendant, controls }, ref) {
  return (
    <div className="relative flex items-center">
      <LuSearch
        aria-hidden
        className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground"
      />
      <input
        ref={ref}
        type="search"
        role="combobox"
        aria-label="Search settings"
        aria-expanded={controls !== undefined}
        aria-controls={controls}
        aria-autocomplete="list"
        aria-activedescendant={activeDescendant}
        value={value}
        placeholder="Search"
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        className="w-full rounded-md border border-border bg-background py-1 pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary [&::-webkit-search-cancel-button]:hidden"
      />
      {value !== '' && (
        <button
          type="button"
          aria-label="Clear search"
          title="Clear search"
          onClick={() => onChange('')}
          className="absolute right-1.5 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
        >
          <LuX aria-hidden className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
});

/** One navigable row: a page, or an entry on it. */
type Row = { key: string; pageId: SettingsPageKey; entry?: SettingsSearchEntry };

export type SettingsSearchResults = {
  rows: Row[];
  results: ReturnType<typeof searchSettings>;
};

/** Search `index` and flatten the result into keyboard rows, in the order they are drawn. */
export function useSettingsSearch(
  index: readonly SettingsSearchEntry[],
  query: string,
  pageOrder: readonly string[],
): SettingsSearchResults {
  return useMemo(() => {
    const results = searchSettings(index, query, pageOrder);
    const rows: Row[] = [];
    for (const page of results) {
      rows.push({ key: `page:${page.pageId}`, pageId: page.pageId as SettingsPageKey });
      for (const hit of page.entries.slice(0, ENTRIES_PER_PAGE)) {
        rows.push({ key: hit.entry.id, pageId: page.pageId as SettingsPageKey, entry: hit.entry });
      }
    }
    return { rows, results };
  }, [index, query, pageOrder]);
}

/** Keyboard handling for the input: ↑/↓ move, Enter opens, Esc clears (or blurs when already empty). */
export function useSettingsSearchKeys(
  query: string,
  setQuery: (value: string) => void,
  rows: readonly Row[],
  open: (row: Row) => void,
  idPrefix: string,
) {
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [query]);
  const current = rows[Math.min(active, rows.length - 1)];
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      // Esc is the input's own here — a view or modal above must not also read it.
      event.stopPropagation();
      event.preventDefault();
      if (query !== '') setQuery('');
      else event.currentTarget.blur();
      return;
    }
    // Enter or an arrow that commits an IME composition is the input method's, not ours.
    if (rows.length === 0 || event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => (i + 1) % rows.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => (i - 1 + rows.length) % rows.length);
    } else if (event.key === 'Enter' && current) {
      event.preventDefault();
      open(current);
    }
  };
  // Ids by row position: unique per view (the `useId` prefix) and never two keys folded into one.
  const indexOf = new Map(rows.map((row, i) => [row.key, i]));
  const optionId = (key: string) => `${idPrefix}-opt-${indexOf.get(key) ?? -1}`;
  return {
    active: current?.key,
    activeDescendant: current ? optionId(current.key) : undefined,
    optionId,
    setActiveKey: (key: string) =>
      setActive(
        Math.max(
          0,
          rows.findIndex((row) => row.key === key),
        ),
      ),
    onKeyDown,
  };
}

/** An entry's accessible name: `Section › Label`, or the label alone when there is no distinct section. */
const entryName = (entry: SettingsSearchEntry): string =>
  entry.section && entry.section !== entry.label
    ? `${entry.section} › ${entry.label}`
    : entry.label;

/** The secondary line under an entry: why it matched when its label alone does not say. */
function secondary(hit: SettingsSearchHit, query: string): string | null {
  const { entry, fields } = hit;
  if (fields.has('description') && entry.description) return entry.description;
  if (fields.has('keywords') && !fields.has('label')) {
    const keyword = entry.keywords?.find((k) => highlightSegments(k, query).some((s) => s.match));
    if (keyword) return keyword;
  }
  return null;
}

export function SettingsSearchResultsList({
  query,
  results,
  pages,
  activeKey,
  activePage,
  onHover,
  onOpen,
  listId,
  optionId,
}: {
  query: string;
  results: SettingsSearchResults['results'];
  pages: readonly SettingsPageDef[];
  activeKey: string | undefined;
  activePage: SettingsPageKey | undefined;
  onHover: (key: string) => void;
  onOpen: (row: Row) => void;
  listId: string;
  optionId: (key: string) => string;
}) {
  if (results.length === 0) {
    return (
      <p role="status" className="px-3 py-4 text-center text-xs text-muted-foreground">
        No results for “{query.trim()}”
      </p>
    );
  }
  const byId = new Map(pages.map((page) => [page.id, page]));
  const rowClass = (key: string) =>
    `flex w-full cursor-pointer items-start gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors ${
      key === activeKey
        ? 'bg-accent text-foreground'
        : 'text-muted-foreground hover:text-foreground'
    }`;
  return (
    <ul
      id={listId}
      role="listbox"
      aria-label="Settings search results"
      className="flex flex-col gap-1 px-2"
    >
      {results.map((result) => {
        const page = byId.get(result.pageId as SettingsPageKey);
        if (!page) return null;
        const Icon = page.icon;
        const pageKey = `page:${page.id}`;
        const shown = result.entries.slice(0, ENTRIES_PER_PAGE);
        const more = result.entries.length - shown.length;
        return (
          <li key={page.id} role="presentation" className="flex flex-col gap-0.5">
            <div
              id={optionId(pageKey)}
              role="option"
              aria-selected={pageKey === activeKey}
              aria-label={page.label}
              aria-current={page.id === activePage ? 'page' : undefined}
              data-settings-search-page={page.id}
              onMouseEnter={() => onHover(pageKey)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onOpen({ key: pageKey, pageId: page.id })}
              className={`${rowClass(pageKey)} items-center font-medium text-foreground`}
            >
              {Icon && <Icon aria-hidden className="h-3.5 w-3.5 shrink-0" />}
              <span className="truncate">
                <Highlight text={page.label} query={query} />
              </span>
            </div>
            {shown.length > 0 && (
              <ul
                role="presentation"
                className="ml-3 flex flex-col gap-0.5 border-l border-border/40 pl-1.5"
              >
                {shown.map((hit) => {
                  const key = hit.entry.id;
                  const extra = secondary(hit, query);
                  return (
                    <li key={key} role="presentation">
                      <div
                        id={optionId(key)}
                        role="option"
                        aria-selected={key === activeKey}
                        aria-label={entryName(hit.entry)}
                        data-settings-search-entry={key}
                        onMouseEnter={() => onHover(key)}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => onOpen({ key, pageId: page.id, entry: hit.entry })}
                        className={rowClass(key)}
                      >
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate">
                            {hit.entry.section && hit.entry.section !== hit.entry.label && (
                              <span className="text-muted-foreground/70">
                                <Highlight text={hit.entry.section} query={query} /> ›{' '}
                              </span>
                            )}
                            <Highlight text={hit.entry.label} query={query} />
                          </span>
                          {extra && (
                            <span className="line-clamp-2 text-[11px] text-muted-foreground/80">
                              <Highlight text={extra} query={query} />
                            </span>
                          )}
                        </span>
                      </div>
                    </li>
                  );
                })}
                {more > 0 && (
                  <li className="px-2 py-0.5 text-[11px] text-muted-foreground/70">+{more} more</li>
                )}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
