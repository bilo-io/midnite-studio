import { useCallback, useMemo, useState } from 'react';

import type { SuiteAppId } from '@midnite/studio-shared';
import { LuLayoutGrid, LuPencil, LuPin, LuPlus, LuRotateCcw, LuX } from 'react-icons/lu';

import { WidgetBoard } from '../board/widget-board';
import { WidgetPicker } from '../board/widget-picker';
import type { NavConfig } from '../shell/nav-config';
import { getSuiteDashboardStore } from './suite-dashboard-store';
import {
  allowedWidgetsForApp,
  defaultLayoutForApp,
  SUITE_WIDGET_CATEGORIES,
  SUITE_WIDGETS,
  type SuiteWidgetId,
  type SuiteWidgetLayout,
} from './suite-widget-ids';
import { renderSuiteWidget, type ExtraWidgetRenderers } from './suite-widgets';

export type SuiteDashboardViewProps = {
  app: SuiteAppId;
  appName: string;
  nav: NavConfig;
  onNavigate: (view: string) => void;
  extraWidgets?: ExtraWidgetRenderers;
};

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
  const setScratch = useStore((s) => s.setScratch);
  const resetBoard = useStore((s) => s.resetBoard);

  const [editing, setEditing] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const activeBoard = boards[activeTabId] ?? { layout: defaultLayout };
  const allowedSet = useMemo(() => new Set(available.map((w) => w.id)), [available]);
  const visibleLayout = useMemo(
    () => activeBoard.layout.filter((item) => allowedSet.has(item.i)),
    [activeBoard.layout, allowedSet],
  );
  const onBoardIds = useMemo(() => new Set(visibleLayout.map((item) => item.i)), [visibleLayout]);

  const pickerGroups = useMemo(
    () => SUITE_WIDGET_CATEGORIES.map(({ key, label }) => ({ key, label, specs: available.filter((spec) => spec.category === key) })),
    [available],
  );

  const handleLayoutChange = useCallback((next: SuiteWidgetLayout[]) => setLayout(activeTabId, next), [activeTabId, setLayout]);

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
        <WidgetPicker
          groups={pickerGroups}
          onBoard={onBoardIds}
          onAdd={(id) => addWidget(activeTabId, id)}
          onClose={() => setPickerOpen(false)}
          placeholder={`Filter widgets for ${appName}…`}
        />
      ) : null}

      {/* Grid body */}
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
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
        ) : (
          <WidgetBoard
            layout={visibleLayout}
            specs={SUITE_WIDGETS}
            editing={editing}
            onLayoutChange={handleLayoutChange}
            renderWidget={(id) =>
              renderSuiteWidget(id, {
                nav,
                onNavigate,
                scratch: activeBoard.scratch ?? '',
                onScratchChange: (next) => setScratch(activeTabId, next),
                extraWidgets,
              })
            }
          />
        )}
      </div>
    </div>
  );
}
