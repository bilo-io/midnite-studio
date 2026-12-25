import { addBoardWidget, readBoardLayout, type BoardItem } from '@midnite/studio-frame';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { OVERVIEW_DEFAULT_LAYOUT, OVERVIEW_WIDGETS, type OverviewWidgetId } from './overview-widgets';

export const OVERVIEW_STORAGE_KEY = 'midnite-guardian.overview';

type Layout = BoardItem<OverviewWidgetId>[];
export type OverviewBoardState = {
  layout: Layout;
  setLayout: (layout: Layout) => void;
  addWidget: (id: OverviewWidgetId) => void;
  reset: () => void;
};

export const defaultOverviewLayout = (): Layout => OVERVIEW_DEFAULT_LAYOUT.map((item) => ({ ...item }));

/** The Overview's arrangement, kept across restarts. A blob that is not a layout falls back to the default one. */
export const useOverviewBoard = create<OverviewBoardState>()(
  persist(
    (set) => ({
      layout: defaultOverviewLayout(),
      setLayout: (layout) => set({ layout }),
      addWidget: (id) => set((s) => ({ layout: addBoardWidget(s.layout, OVERVIEW_WIDGETS[id]) })),
      reset: () => set({ layout: defaultOverviewLayout() }),
    }),
    {
      name: OVERVIEW_STORAGE_KEY,
      partialize: ({ layout }) => ({ layout }),
      merge: (persisted, current) => ({
        ...current,
        layout: readBoardLayout((persisted as { layout?: unknown } | undefined)?.layout, OVERVIEW_WIDGETS) ?? current.layout,
      }),
    },
  ),
);
