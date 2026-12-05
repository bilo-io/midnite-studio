import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { fixtures } from '../../../test-support/fixtures';
import { renderView } from '../../../test-support/render';
import { discardPendingWrites } from '../../store/debounced-storage';
import { readSessionActiveView, SESSION_ACTIVE_VIEW_KEY, useUiStore } from '../../store/ui-store';
import { SettingsView } from './settings-view';

/**
 * Migrated from `e2e/settings-pages.spec.ts` (Phase 116 Theme C, wave C7a): "a folded category
 * stays folded across a reload". A real page reload is `zustand/persist` writing to storage and a
 * fresh store reading it back; here the same storage is kept and the store is told to rehydrate
 * from it after its in-memory copy is wiped, which is the half the reload actually exercises.
 *
 * Stays e2e in that spec: the bottom-only Settings entry (the app's outer rail) and the two
 * nav lock/pin tests (`--nav-offset` computed style and a real pointer hover).
 */

afterEach(cleanup);

const nav = () => within(screen.getByRole('navigation', { name: 'Settings pages' }));
const groupBody = (id: string) =>
  document.querySelector(`#settings-group-${id} > div`) as HTMLElement;

describe('Settings pages, across a reload', () => {
  it('a folded category stays folded across a reload', async () => {
    renderView(<SettingsView />, {
      fixtures,
      uiState: { selectedRepoId: 'repo-1', activeView: 'settings', collapsedSettingsGroups: [] },
    });

    fireEvent.click(nav().getByRole('button', { name: 'System & Maintenance' }));
    expect(groupBody('system').hasAttribute('inert')).toBe(true);

    // The reload: the view tree and the in-memory store are gone, the persisted copy is not.
    window.dispatchEvent(new Event('pagehide')); // the debounced writer flushes on unload
    cleanup();
    const sessionView = sessionStorage.getItem(SESSION_ACTIVE_VIEW_KEY);
    useUiStore.setState({ collapsedSettingsGroups: [], activeView: 'graph' });
    // Wiping memory is not a user write: drop the debounced copy of it, keep what unload flushed.
    discardPendingWrites();
    // Nor is it the user leaving Settings the user leaving Settings: put back what a reload would keep.
    if (sessionView) sessionStorage.setItem(SESSION_ACTIVE_VIEW_KEY, sessionView);
    await useUiStore.persist.rehydrate();

    // A reload restores the view you were on (kept in `sessionStorage`, read once at boot), so
    // Settings is still the active page.
    useUiStore.setState({ activeView: readSessionActiveView() });
    expect(useUiStore.getState().activeView).toBe('settings');
    renderView(<SettingsView />, { fixtures });

    expect(
      nav().getByRole('button', { name: 'System & Maintenance' }).getAttribute('aria-expanded'),
    ).toBe('false');
    expect(groupBody('system').hasAttribute('inert')).toBe(true);
    // Only that one: the rest come back open, not all-collapsed.
    expect(
      nav().getByRole('button', { name: 'General & UI' }).getAttribute('aria-expanded'),
    ).toBe('true');
  });
});
