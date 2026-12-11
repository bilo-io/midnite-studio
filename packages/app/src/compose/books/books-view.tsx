import { LedgerWorkspace } from '@midnite/studio-feature-ledger/renderer';

import { useBooksUi } from './books-ui-store';

export function BooksView() {
  const tab = useBooksUi((s) => s.tab);
  const setTab = useBooksUi((s) => s.setTab);
  return <LedgerWorkspace tab={tab} onTabChange={setTab} showTabs={false} />;
}

export default BooksView;
