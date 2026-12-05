import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { fixtures } from '../../../test-support/fixtures';
import { renderView } from '../../../test-support/render';
import { SettingsView } from './settings-view';

/**
 * Migrated from `e2e/graph-themes.spec.ts` (Phase 116 Theme C, wave C7b): "the settings picker
 * previews every style". Settings is mounted whole, so the page navigation is the real one: the
 * Graph page lists all five styles, and Motion and Density are on the Appearance page.
 */

const THEMES = ['Classic', 'Git Graph', 'Git Extensions', 'Sourcetree', 'GitKraken'] as const;

afterEach(cleanup);

describe('Settings > Graph', () => {
  it('the settings picker previews every style', async () => {
    renderView(<SettingsView />, { fixtures, uiState: { activeView: 'settings' } });
    const nav = within(screen.getByRole('navigation', { name: 'Settings pages' }));

    fireEvent.click(nav.getByRole('button', { name: 'Graph' }));
    for (const label of THEMES) {
      await waitFor(() =>
        expect(screen.getByRole('button', { name: new RegExp(`^${label}`) })).toBeTruthy(),
      );
    }

    // Motion and Density are the Appearance page, not this one.
    fireEvent.click(nav.getByRole('button', { name: 'Appearance' }));
    expect(await screen.findByRole('radiogroup', { name: 'Motion' })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Density' })).toBeTruthy();
  });
});
