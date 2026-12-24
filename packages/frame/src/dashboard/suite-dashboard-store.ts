import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { persist } from 'zustand/middleware';

import type { SuiteAppId } from '@midnite/studio-shared';

import { SUITE_NEW_TAB_LAYOUT, SUITE_WIDGETS, type SuiteWidgetId, type SuiteWidgetLayout } from './suite-widget-ids';

export type SuiteDashboardTab = {
  id: string;
  name: string;
  pinned?: boolean;
};

export type SuiteDashboardBoard = {
  layout: SuiteWidgetLayout[];
  scratch?: string;
};

type SuiteDashboardState = {
  tabs: SuiteDashboardTab[];
  activeTabId: string;
  boards: Record<string, SuiteDashboardBoard>;
  setActiveTab: (id: string) => void;
  addTab: () => void;
  closeTab: (id: string) => void;
  renameTab: (id: string, name: string) => void;
  togglePinTab: (id: string) => void;
  setLayout: (tabId: string, layout: SuiteWidgetLayout[]) => void;
  addWidget: (tabId: string, id: SuiteWidgetId) => void;
  removeWidget: (tabId: string, id: SuiteWidgetId) => void;
  setScratch: (tabId: string, scratch: string) => void;
  resetBoard: (tabId: string) => void;
};

export const DEFAULT_SUITE_TAB_ID = 'default';
const MAX_TABS = 10;
const MAX_NAME_LEN = 40;

const stores = new Map<string, UseBoundStore<StoreApi<SuiteDashboardState>>>();

export function getSuiteDashboardStore(
  app: SuiteAppId,
  defaultLayout: SuiteWidgetLayout[],
): UseBoundStore<StoreApi<SuiteDashboardState>> {
  const key = `midnite-suite.dashboard.${app}`;
  const existing = stores.get(key);
  if (existing) return existing;

  const seedDefault = (): SuiteDashboardBoard => ({
    layout: defaultLayout.map((item) => ({ ...item })),
  });

  const store = create<SuiteDashboardState>()(
    persist(
      (set) => ({
        tabs: [{ id: DEFAULT_SUITE_TAB_ID, name: 'Dashboard' }],
        activeTabId: DEFAULT_SUITE_TAB_ID,
        boards: { [DEFAULT_SUITE_TAB_ID]: seedDefault() },
        setActiveTab: (id) =>
          set((s) => (s.tabs.some((t) => t.id === id) ? { activeTabId: id } : s)),
        addTab: () =>
          set((s) => {
            if (s.tabs.length >= MAX_TABS) return s;
            const id = `tab-${Date.now()}`;
            const num = s.tabs.length + 1;
            return {
              tabs: [...s.tabs, { id, name: `Dashboard ${num}` }],
              activeTabId: id,
              boards: {
                ...s.boards,
                [id]: { layout: SUITE_NEW_TAB_LAYOUT.map((item) => ({ ...item })) },
              },
            };
          }),
        closeTab: (id) =>
          set((s) => {
            const tab = s.tabs.find((t) => t.id === id);
            if (!tab || id === DEFAULT_SUITE_TAB_ID || tab.pinned || s.tabs.length <= 1) return s;
            const tabs = s.tabs.filter((t) => t.id !== id);
            const boards = { ...s.boards };
            delete boards[id];
            const activeTabId = s.activeTabId === id ? (tabs[0]?.id ?? DEFAULT_SUITE_TAB_ID) : s.activeTabId;
            return { tabs, boards, activeTabId };
          }),
        renameTab: (id, raw) =>
          set((s) => {
            const name = raw.trim().slice(0, MAX_NAME_LEN);
            if (!name) return s;
            return { tabs: s.tabs.map((t) => (t.id === id ? { ...t, name } : t)) };
          }),
        togglePinTab: (id) =>
          set((s) => {
            if (id === DEFAULT_SUITE_TAB_ID) return s;
            const next = s.tabs.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t));
            const anchor = next.filter((t) => t.id === DEFAULT_SUITE_TAB_ID);
            const rest = next.filter((t) => t.id !== DEFAULT_SUITE_TAB_ID);
            return { tabs: [...anchor, ...rest.filter((t) => t.pinned), ...rest.filter((t) => !t.pinned)] };
          }),
        setLayout: (tabId, layout) =>
          set((s) => ({
            boards: {
              ...s.boards,
              [tabId]: { ...(s.boards[tabId] ?? seedDefault()), layout },
            },
          })),
        addWidget: (tabId, id) =>
          set((s) => {
            const current = s.boards[tabId] ?? seedDefault();
            if (current.layout.some((item) => item.i === id)) return s;
            const maxY = current.layout.reduce((acc, item) => Math.max(acc, item.y + item.h), 0);
            const size = SUITE_WIDGETS[id].defaultSize;
            const layout = [...current.layout, { i: id, x: 0, y: maxY, w: size.w, h: size.h }];
            return { boards: { ...s.boards, [tabId]: { ...current, layout } } };
          }),
        removeWidget: (tabId, id) =>
          set((s) => {
            const current = s.boards[tabId] ?? seedDefault();
            return {
              boards: {
                ...s.boards,
                [tabId]: { ...current, layout: current.layout.filter((item) => item.i !== id) },
              },
            };
          }),
        setScratch: (tabId, scratch) =>
          set((s) => {
            const current = s.boards[tabId] ?? seedDefault();
            return { boards: { ...s.boards, [tabId]: { ...current, scratch } } };
          }),
        resetBoard: (tabId) =>
          set((s) => ({
            boards: {
              ...s.boards,
              [tabId]: tabId === DEFAULT_SUITE_TAB_ID ? seedDefault() : { layout: SUITE_NEW_TAB_LAYOUT.map((i) => ({ ...i })) },
            },
          })),
      }),
      { name: key },
    ),
  );

  stores.set(key, store);
  return store;
}
