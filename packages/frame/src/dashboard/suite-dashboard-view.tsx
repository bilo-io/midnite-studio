import { useMemo, useState } from 'react';

import type { SuiteAppId } from '@midnite/studio-shared';
import GridLayout, { useContainerWidth, type LayoutItem } from 'react-grid-layout';
import { LuGripHorizontal, LuLayoutGrid, LuPencil, LuPin, LuPlus, LuRotateCcw, LuSearch, LuTrash2, LuX } from 'react-icons/lu';

import type { NavConfig } from '../shell/nav-config';
import { getSuiteDashboardStore } from './suite-dashboard-store';
import {
  allowedWidgetsForApp,
  defaultLayoutForApp,
  SUITE_GRID_COLS,
  SUITE_GRID_MARGIN,
  SUITE_ROW_HEIGHT,
  SUITE_WIDGET_CATEGORIES,
  SUITE_WIDGETS,
  type SuiteWidgetId,
  type SuiteWidgetLayout,
  type SuiteWidgetSpec,
} from './suite-widget-ids';
import { renderSuiteWidget, type ExtraWidgetRenderers } from './suite-widgets';

export type SuiteDashboardViewProps = {
  app: SuiteAppId;
  appName: string;
  nav: NavConfig;
  onNavigate: (view: string) => void;
  extraWidgets?: ExtraWidgetRenderers;
};

const DRAG_HANDLE_CLASS = 'suite-dashboard-drag-handle';
const NO_DRAG_CLASS = 'suite-dashboard-no-drag';

export function SuiteDashboardView({ app, appName, nav, onNavigate, extraWidgets }: SuiteDashboardViewProps) {
  const extraIds = useMemo(
    () => (extraWidgets ? (Object.keys(extraWidgets) as SuiteWidgetId[]) : []),
    [extraWidgets],
  );
  const available = useMemo(() => allowedWidgetsForApp(app, extraIds), [app, extraIds]);
  const defaultLayout = useMemo(() => defaultLayoutForApp(app, extraIds), [app, extraIds]);
  const useStore = useMemo(() => getSuiteDashboardStore(app, defaultLayout), [app, defaultLayout]);

  const tabs = useStore((s) => s.tabs);
  const activeTabId = useStore((s) => s.activeTabId);
  const boards = useStore((s) => s.boards);
  const setActiveTab = useStore((s) => s.setActiveTab);
  const addTab = useStore((s) => s.addTab);
  const closeTab = useStore((s) => s.closeTab);
  const togglePinTab = useStore((s) => s.togglePinTab);
  const setLayout = useStore((s) => s.setLayout);
  const addWidget = useStore((s) => s.addWidget);
  const removeWidget = useStore((s) => s.removeWidget);
  const setScratch = useStore((s) => s.setScratch);
  const resetBoard = useStore((s) => s.resetBoard);

  const [editing, setEditing] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');

  const { width, containerRef, mounted } = useContainerWidth({ initialWidth: 960 });

  const activeBoard = boards[activeTabId] ?? { layout: defaultLayout };
  const allowedSet = useMemo(() => new Set(available.map((w) => w.id)), [available]);
  const visibleLayout = useMemo(
    () => activeBoard.layout.filter((item) => allowedSet.has(item.i)),
    [activeBoard.layout, allowedSet],
  );
  const onBoardIds = useMemo(() => new Set(visibleLayout.map((item) => item.i)), [visibleLayout]);

  const groupedAvailable = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return SUITE_WIDGET_CATEGORIES.map(({ key, label }) => ({
      category: key,
      label,
      specs: available.filter(
        (spec) =>
          spec.category === key &&
          (needle === '' || spec.title.toLowerCase().includes(needle) || spec.description.toLowerCase().includes(needle)),
      ),
    })).filter((g) => g.specs.length > 0);
  }, [available, query]);

  const handleLayoutChange = (next: readonly LayoutItem[]) => {
    const mapped: SuiteWidgetLayout[] = next
      .filter((item): item is LayoutItem & { i: SuiteWidgetId } => allowedSet.has(item.i as SuiteWidgetId))
      .map((item) => ({ i: item.i, x: item.x, y: item.y, w: item.w, h: item.h }));
    setLayout(activeTabId, mapped);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background" data-testid="suite-dashboard-view">
      {/* Header: tabs + customisation controls */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
          {tabs.map((tab) => {
            const active = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                className={`group flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  active ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                }`}
              >
                <button type="button" onClick={() => setActiveTab(tab.id)} className="truncate">
                  {tab.name}
                </button>
                {tab.id !== 'default' ? (
                  <>
                    <button
                      type="button"
                      aria-label={tab.pinned ? 'Unpin dashboard' : 'Pin dashboard'}
                      onClick={() => togglePinTab(tab.id)}
                      className={`rounded p-0.5 hover:bg-background/60 ${tab.pinned ? 'text-primary' : 'opacity-0 group-hover:opacity-100'}`}
                    >
                      <LuPin className="h-3 w-3" />
                    </button>
                    {!tab.pinned ? (
                      <button
                        type="button"
                        aria-label={`Close ${tab.name}`}
                        onClick={() => closeTab(tab.id)}
                        className="rounded p-0.5 opacity-0 hover:bg-background/60 group-hover:opacity-100"
                      >
                        <LuX className="h-3 w-3" />
                      </button>
                    ) : null}
                  </>
                ) : null}
              </div>
            );
          })}
          {tabs.length < 10 ? (
            <button
              type="button"
              aria-label="New dashboard"
              title="New dashboard"
              onClick={addTab}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <LuPlus className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPickerOpen((o) => !o)}
            className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
          >
            <LuLayoutGrid className="h-3.5 w-3.5" />
            <span>Add widget</span>
          </button>
          <button
            type="button"
            onClick={() => setEditing((e) => !e)}
            className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
              editing
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground'
            }`}
          >
            <LuPencil className="h-3.5 w-3.5" />
            <span>{editing ? 'Done' : 'Edit'}</span>
          </button>
          <button
            type="button"
            aria-label="Reset dashboard"
            title="Reset dashboard to default"
            onClick={() => resetBoard(activeTabId)}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <LuRotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Add-widget drawer */}
      {pickerOpen ? (
        <div className="shrink-0 border-b border-border bg-muted/30 px-4 py-3" data-testid="suite-widget-picker">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="relative flex-1 max-w-xs">
              <LuSearch className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Filter widgets for ${appName}…`}
                className="w-full rounded-md border border-border bg-background py-1 pl-8 pr-2.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <button
              type="button"
              aria-label="Close widget picker"
              onClick={() => setPickerOpen(false)}
              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <LuX className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex flex-col gap-3 max-h-64 overflow-y-auto">
            {groupedAvailable.map((group) => (
              <div key={group.category}>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {group.label}
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                  {group.specs.map((spec: SuiteWidgetSpec) => {
                    const added = onBoardIds.has(spec.id);
                    return (
                      <button
                        key={spec.id}
                        type="button"
                        disabled={added}
                        onClick={() => addWidget(activeTabId, spec.id)}
                        className="flex flex-col gap-0.5 rounded-md border border-border/70 bg-background p-2 text-left transition-colors hover:bg-accent disabled:opacity-50"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs font-medium">
                          <span>{spec.title}</span>
                          <span className="text-[11px] text-muted-foreground">{added ? 'Added' : '+ Add'}</span>
                        </div>
                        <span className="line-clamp-2 text-[11px] text-muted-foreground">{spec.description}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Grid body */}
      <div ref={containerRef} className="min-h-0 flex-1 overflow-y-auto p-3">
        {visibleLayout.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-xs text-muted-foreground">
            <p>This dashboard has no widgets yet.</p>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="rounded-md border border-border px-3 py-1.5 font-medium text-foreground hover:bg-accent"
            >
              Add widget
            </button>
          </div>
        ) : mounted ? (
          <GridLayout
            width={width}
            layout={visibleLayout.map((item) => {
              const spec = SUITE_WIDGETS[item.i];
              return { ...item, minW: spec.minW, minH: spec.minH };
            })}
            gridConfig={{
              cols: SUITE_GRID_COLS,
              rowHeight: SUITE_ROW_HEIGHT,
              margin: SUITE_GRID_MARGIN,
            }}
            dragConfig={{
              enabled: editing,
              handle: `.${DRAG_HANDLE_CLASS}`,
              cancel: `.${NO_DRAG_CLASS}`,
            }}
            resizeConfig={{
              enabled: editing,
            }}
            onLayoutChange={handleLayoutChange}
          >
            {visibleLayout.map((item) => {
              const spec = SUITE_WIDGETS[item.i];
              return (
                <div
                  key={item.i}
                  className="flex flex-col overflow-hidden rounded-lg border border-border/80 bg-card text-card-foreground shadow-sm"
                >
                  <div
                    className={`flex shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 py-1.5 ${
                      editing ? `${DRAG_HANDLE_CLASS} cursor-grab` : ''
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      {editing ? <LuGripHorizontal className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> : null}
                      <span className="truncate text-xs font-medium">{spec.title}</span>
                    </div>
                    {editing ? (
                      <button
                        type="button"
                        aria-label={`Remove ${spec.title}`}
                        onClick={() => removeWidget(activeTabId, item.i)}
                        className={`${NO_DRAG_CLASS} rounded p-0.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive`}
                      >
                        <LuTrash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto p-3">
                    {renderSuiteWidget(item.i, {
                      nav,
                      onNavigate,
                      scratch: activeBoard.scratch ?? '',
                      onScratchChange: (next) => setScratch(activeTabId, next),
                      extraWidgets,
                    })}
                  </div>
                </div>
              );
            })}
          </GridLayout>
        ) : null}
      </div>
    </div>
  );
}
