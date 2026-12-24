import { describe, expect, it } from 'vitest';

import { allowedWidgetsForApp, defaultLayoutForApp, type SuiteWidgetId } from './suite-widget-ids';

describe('Suite Dashboard per-app configuration', () => {
  it('restricts available widgets to features each app offers', () => {
    const healthIds = allowedWidgetsForApp('health').map((w) => w.id);
    expect(healthIds).not.toContain('agent-roster');
    expect(healthIds).not.toContain('forge-pulls');
    expect(healthIds).not.toContain('fin-chart');
    expect(healthIds).toContain('clock');
    expect(healthIds).toContain('quick-nav');

    const agentsIds = allowedWidgetsForApp('agents').map((w) => w.id);
    expect(agentsIds).toContain('agent-roster');
    expect(agentsIds).toContain('recent-sessions');
    expect(agentsIds).toContain('forge-pulls');
    expect(agentsIds).not.toContain('fin-chart');

    const moneyIds = allowedWidgetsForApp('money', ['fin-bank-cards', 'fin-chart']).map((w) => w.id);
    expect(moneyIds).toContain('fin-bank-cards');
    expect(moneyIds).toContain('fin-chart');
    expect(moneyIds).not.toContain('agent-roster');
  });

  it('gives each app a non-empty default dashboard layout using only allowed widgets', () => {
    const apps = ['agents', 'git', 'mind', 'vanguard', 'media', 'gamedev', 'browser', 'health', 'science', 'startup'] as const;
    for (const app of apps) {
      const allowed = new Set(allowedWidgetsForApp(app).map((w) => w.id));
      const layout = defaultLayoutForApp(app);
      expect(layout.length).toBeGreaterThan(0);
      for (const item of layout) expect(allowed.has(item.i)).toBe(true);
    }

    const moneyExtras: SuiteWidgetId[] = [
      'fin-bank-cards',
      'fin-assets',
      'fin-allocation',
      'fin-chart',
      'fin-watchlist',
      'fin-markets',
      'fin-transactions',
      'fin-news',
    ];
    const moneyLayout = defaultLayoutForApp('money', moneyExtras);
    expect(moneyLayout.map((i) => i.i)).toContain('fin-bank-cards');
    expect(moneyLayout.map((i) => i.i)).toContain('fin-chart');
  });
});
