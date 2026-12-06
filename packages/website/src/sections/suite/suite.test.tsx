import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SITE_APPS } from '../../apps/catalog';
import { LauncherMock } from '../hero/launcher-mock';

import { Suite } from './suite';

describe('Suite', () => {
  it('links a card per app to that app’s slide on the Apps page', () => {
    render(<Suite />);
    for (const app of SITE_APPS) {
      // Side cards in the ring are aria-hidden: only the selected one is in the accessibility tree.
      const card = screen.getByRole('link', { name: new RegExp(`^Midnyte ${app.name}\\b`), hidden: true });
      expect(card.getAttribute('href')).toBe(`/apps/#${app.id}`);
    }
  });

  it('starts on the first app, with only it exposed to assistive tech', () => {
    render(<Suite />);
    const first = SITE_APPS[0]!;
    const exposed = screen.getAllByRole('link').filter((link) => link.getAttribute('href')?.startsWith('/apps/#'));
    expect(exposed.map((link) => link.getAttribute('href'))).toEqual([`/apps/#${first.id}`]);
  });

  it('filters the ring by group, keeping at least one group on', () => {
    render(<Suite />);
    const utilities = SITE_APPS.filter((app) => app.section === 'utilities');
    fireEvent.click(screen.getByRole('button', { name: /^Apps$/ }));
    const shown = screen.getAllByRole('link', { hidden: true }).filter((link) => link.getAttribute('href')?.startsWith('/apps/#'));
    expect(shown).toHaveLength(utilities.length);
    // The last group on cannot be turned off.
    const utilityPill = screen.getByRole('button', { name: /Utility apps/ });
    fireEvent.click(utilityPill);
    expect(utilityPill.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('LauncherMock', () => {
  it('draws a tile per app, each linking to its slide', () => {
    render(<LauncherMock />);
    for (const app of SITE_APPS) {
      expect(screen.getByRole('link', { name: app.name }).getAttribute('href')).toBe(`/apps/#${app.id}`);
    }
  });
});
