// vitest/jsdom: LedgerWorkspace renders the Startup-style underline tab strip, switches tabs, and hides it when a host drives navigation.
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LEDGER_TABS, LedgerWorkspace } from './ledger-workspace';
import { mountLedger, teardownLedger } from './test-harness';

afterEach(teardownLedger);

describe('LedgerWorkspace', () => {
  it('shows the empty state and a Startup-styled tab strip with icons', async () => {
    mountLedger(<LedgerWorkspace />, { seed: false });
    expect(await screen.findByText('No books yet')).toBeTruthy();

    const tablist = screen.getByRole('tablist', { name: 'Books sections' });
    expect(tablist.className).toBe('flex shrink-0 gap-1 overflow-x-auto border-b border-border px-4');

    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(LEDGER_TABS.length);

    for (const [index, tabEl] of tabs.entries()) {
      expect(tabEl.textContent).toBe(LEDGER_TABS[index]?.label);
      const icon = tabEl.querySelector('svg');
      expect(icon).not.toBeNull();
      expect(icon?.getAttribute('aria-hidden')).toBe('true');
      expect(icon?.getAttribute('class')).toContain('h-3.5');
      expect(icon?.getAttribute('class')).toContain('w-3.5');
    }

    const overviewTab = screen.getByRole('tab', { name: 'Overview' });
    const journalTab = screen.getByRole('tab', { name: 'Journal' });
    expect(overviewTab.getAttribute('aria-selected')).toBe('true');
    expect(overviewTab.className).toBe('flex items-center gap-1.5 px-3 py-2 text-xs border-b-2 border-primary font-medium text-foreground');
    expect(journalTab.getAttribute('aria-selected')).toBe('false');
    expect(journalTab.className).toBe('flex items-center gap-1.5 px-3 py-2 text-xs text-muted-foreground hover:text-foreground');
  });

  it('switches tabs with active underline styling, and hides the strip when a host drives it', async () => {
    const onTabChange = vi.fn();
    const { rerender } = mountLedger(<LedgerWorkspace onTabChange={onTabChange} />, { seed: false });

    const overviewTab = screen.getByRole('tab', { name: 'Overview' });
    const journalTab = screen.getByRole('tab', { name: 'Journal' });

    fireEvent.click(journalTab);
    expect(onTabChange).toHaveBeenCalledWith('journal');
    expect(journalTab.getAttribute('aria-selected')).toBe('true');
    expect(journalTab.className).toBe('flex items-center gap-1.5 px-3 py-2 text-xs border-b-2 border-primary font-medium text-foreground');
    expect(overviewTab.getAttribute('aria-selected')).toBe('false');
    expect(overviewTab.className).toBe('flex items-center gap-1.5 px-3 py-2 text-xs text-muted-foreground hover:text-foreground');
    expect(screen.getByRole('main', { name: 'Journal' })).toBeTruthy();

    rerender(<LedgerWorkspace tab="tax" showTabs={false} />);
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.getByLabelText('Tax')).toBeTruthy();
  });
});
