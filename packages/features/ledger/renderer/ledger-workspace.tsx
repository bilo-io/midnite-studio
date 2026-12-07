import { useState } from 'react';
import { LuArrowLeftRight, LuBookOpen, LuCalculator, LuChartColumn, LuLayoutDashboard, LuListTree } from 'react-icons/lu';

import { Accounts } from './accounts';
import { useLedgerSync } from './ledger-data';
import { useLedgerUiStore } from './ledger-ui-store';
import { ImportView } from './import-view';
import { Journal } from './journal';
import { Overview } from './overview';
import { ReportsView } from './reports-view';
import { TaxView } from './tax-view';

export const LEDGER_TABS = [
  { id: 'overview', label: 'Overview', icon: LuLayoutDashboard },
  { id: 'journal', label: 'Journal', icon: LuBookOpen },
  { id: 'accounts', label: 'Accounts', icon: LuListTree },
  { id: 'reports', label: 'Reports', icon: LuChartColumn },
  { id: 'tax', label: 'Tax', icon: LuCalculator },
  { id: 'import', label: 'Import', icon: LuArrowLeftRight },
] as const;

export type LedgerTab = (typeof LEDGER_TABS)[number]['id'];

/**
 * The books workspace: one component with an internal tab strip, because Studio has one view per feature
 * (a suite host drives `tab` from its own rail and hides the strip). Overview, Journal, Accounts, Reports and
 * Import and Tax are all filled.
 */
export function LedgerWorkspace({ tab, onTabChange, showTabs = true }: { tab?: LedgerTab; onTabChange?: (tab: LedgerTab) => void; showTabs?: boolean }) {
  const [own, setOwn] = useState<LedgerTab>('overview');
  const active = tab ?? own;
  useLedgerSync();
  const setSettingsOpen = useLedgerUiStore((st) => st.setSettingsOpen);
  const select = (next: LedgerTab): void => {
    setOwn(next);
    onTabChange?.(next);
  };
  const openSettings = (): void => {
    setSettingsOpen(true);
    select('overview');
  };
  return (
    <div className="flex h-full min-h-0 flex-col" aria-label="Books">
      {showTabs ? (
        <div role="tablist" aria-label="Books sections" className="flex shrink-0 gap-1 overflow-x-auto border-b border-border px-4">
          {LEDGER_TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active === id}
              onClick={() => select(id)}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs ${active === id ? 'border-b-2 border-primary font-medium text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <Icon aria-hidden className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      ) : null}
      <main className="min-h-0 flex-1 overflow-auto p-6" aria-label={LEDGER_TABS.find((t) => t.id === active)?.label}>
        {active === 'overview' ? <Overview onOpenTab={select} /> : null}
        {active === 'journal' ? <Journal onOpenSettings={openSettings} /> : null}
        {active === 'accounts' ? <Accounts /> : null}
        {active === 'import' ? <ImportView /> : null}
        {active === 'reports' ? <ReportsView onOpenTab={select} /> : null}
        {active === 'tax' ? <TaxView /> : null}
      </main>
    </div>
  );
}
