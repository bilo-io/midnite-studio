import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { LEDGER_TABS } from '@midnite/studio-feature-ledger/renderer';

import { ACCOUNTANT_NAV_GROUP } from './accountant-nav';
import { AccountantPane, tabOfView } from './accountant-pane';

afterEach(cleanup);

describe('accountant renderer', () => {
  it('lists six views under one group, matching LedgerWorkspace tabs and icons', () => {
    expect(ACCOUNTANT_NAV_GROUP.id).toBe('accountant');
    expect(ACCOUNTANT_NAV_GROUP.views).toEqual(
      LEDGER_TABS.map(({ id, label, icon }) => ({ id: `accountant.${id}`, label, icon })),
    );
  });

  it('maps a view to its tab, falling back to overview', () => {
    expect(tabOfView('accountant.tax')).toBe('tax');
    expect(tabOfView('nope')).toBe('overview');
  });

  it('renders the empty state with no strip', () => {
    render(<AccountantPane view="accountant.journal" onView={() => {}} />);
    expect(screen.getByText('Create a book on the Overview tab first.')).toBeTruthy();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
  });
});
