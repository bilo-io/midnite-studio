// vitest/jsdom: the Startup rail row's tabs follow the module's nav group, switch the pane, and a link's tab lands.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { STARTUP_NAV_GROUP } from '@midnite/studio-module-startup/renderer';
import { STARTUP_DEFAULT_TAB, STARTUP_TABS, startupModuleView, type StartupSnapshot } from '@midnite/studio-shared';

import { useStartupUi } from './startup-ui-store';
import { startupTabOf, StartupView } from './startup-view';

const company = { name: 'Acme', currency: 'GBP', address: '', invoicePrefix: 'INV-', paymentTermsDays: 30, openingCash: { minor: 10000000, asOf: '2026-11-01' } };
const snapshot: StartupSnapshot = {
  workspace: { version: 4, fleetProjections: [], company, milestones: [], lines: [], scenarios: [], customers: [], invoices: [], vendors: [], contracts: [], invoiceCounter: 0, ledger: null, fleetCatalog: null, investorUpdates: [] },
  revision: 0,
  readOnly: false,
};

beforeEach(() => {
  window.midniteStudio = {
    startup: { get: vi.fn(async () => ({ ok: true, value: snapshot })), onChanged: () => () => undefined },
  } as unknown as typeof window.midniteStudio;
  useStartupUi.setState({ tab: STARTUP_DEFAULT_TAB });
});
afterEach(() => {
  cleanup();
  window.midniteStudio = undefined;
});

describe('Studio Startup view', () => {
  it('has one tab per view of the module, in the module nav order', () => {
    expect(STARTUP_TABS.map(startupModuleView)).toEqual(STARTUP_NAV_GROUP.views.map((v) => v.id));
  });

  it('opens on Roadmap and switches the pane with its tabs', async () => {
    render(<StartupView />);
    expect(await screen.findByRole('main', { name: 'Roadmap' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Invoices' }));
    expect(await screen.findByRole('main', { name: 'Invoices' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Invoices' }).getAttribute('aria-selected')).toBe('true');
    expect(useStartupUi.getState().tab).toBe('invoices');
  });

  it('lands on the tab a link set before it mounted', async () => {
    useStartupUi.getState().setTab('runway');
    render(<StartupView />);
    expect(await screen.findByRole('main', { name: 'Runway' })).toBeTruthy();
  });

  it('maps a module view back to its tab, and nothing else', () => {
    expect(startupTabOf('startup.vendors')).toBe('vendors');
    expect(startupTabOf('startup.nope')).toBeNull();
    expect(startupTabOf('books')).toBeNull();
  });
});
