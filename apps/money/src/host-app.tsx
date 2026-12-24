import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';

import {
  AccountsWidget,
  AllocationWidget,
  AssetListWidget,
  AssetStackWidget,
  BankCardsWidget,
  BigChartWidget,
  FinanceHostProvider,
  NewsWidget,
  TransactionsWidget,
} from '@midnite/studio-feature-finance/renderer';
import { createSuiteMonitorSegment } from '@midnite/studio-feature-monitor/renderer';
import { ReportIssueHost } from '@midnite/studio-feature-report/renderer';
import {
  FrameChromeProvider,
  ModuleViewRouter,
  SuiteAppShell,
  type ExtraWidgetRenderers,
  type ModulePane,
} from '@midnite/studio-frame';
import { AccountantPane } from '@midnite/studio-module-accountant/renderer';
import { MONEY_APP, MONEY_CHROME, MONEY_FINANCE_HOST, MoneyPane } from '@midnite/studio-module-money/renderer';

import { MONEY_HOST_NAV } from './host-nav';

/** The status bar's monitor segment: "Open Monitor" leaves for the launcher, which routes it to the host that carries Monitor. */
const MONITOR_SEGMENT = createSuiteMonitorSegment({ hosted: new Set(['money']) });

/** Each mounted module's pane, by module id — the view router's table. */
export const MONEY_PANES: Readonly<Record<string, ModulePane>> = {
  money: () => <MoneyPane />,
  accountant: AccountantPane,
};

/** Finance dashboard widgets rendered inside Midnite Money's Dashboard view. */
const MONEY_DASHBOARD_WIDGETS: ExtraWidgetRenderers = {
  'fin-bank-cards': () => <BankCardsWidget />,
  'fin-assets': () => <AssetStackWidget />,
  'fin-allocation': () => <AllocationWidget />,
  'fin-accounts': () => <AccountsWidget />,
  'fin-chart': () => <BigChartWidget />,
  'fin-watchlist': () => <AssetListWidget list="watchlist" />,
  'fin-markets': () => <AssetListWidget list="markets" />,
  'fin-transactions': () => <TransactionsWidget />,
  'fin-news': () => <NewsWidget />,
};

/**
 * Midnite Money as a host (Phase 129 Theme A): the suite shell over a rail of two module groups, Money and
 * Accountant, and the view router handing the active view to its module's pane. The shell wears the report
 * entry; each pane brings its own chrome and host ports.
 */
export function MoneyHostApp() {
  const [view, setView] = useState<string>(MONEY_APP.home);
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }));
  return (
    <QueryClientProvider client={client}>
      <FrameChromeProvider chrome={MONEY_CHROME}>
        <FinanceHostProvider host={MONEY_FINANCE_HOST}>
          <SuiteAppShell
            app="money"
            name={MONEY_APP.name}
            accent={MONEY_APP.accent}
            nav={MONEY_HOST_NAV}
            home={MONEY_APP.home}
            view={view}
            onViewChange={setView}
            statusPanels={{ monitor: MONITOR_SEGMENT }}
            extraWidgets={MONEY_DASHBOARD_WIDGETS}
          >
            {(active) => <ModuleViewRouter nav={MONEY_HOST_NAV} view={active} onView={setView} panes={MONEY_PANES} />}
          </SuiteAppShell>
          <ReportIssueHost app="midnite-money" />
        </FinanceHostProvider>
      </FrameChromeProvider>
    </QueryClientProvider>
  );
}
