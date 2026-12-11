import { create } from 'zustand';

import type { LedgerTab } from '@midnite/studio-feature-ledger/renderer';

export type BooksUiState = {
  tab: LedgerTab;
  setTab: (tab: LedgerTab) => void;
};

export const useBooksUi = create<BooksUiState>((set) => ({
  tab: 'overview',
  setTab: (tab) => set({ tab }),
}));
