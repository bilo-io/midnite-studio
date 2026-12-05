import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { GraphView } from '@midnite/studio-frame/graph';

import { fixtures } from '../../../test-support/fixtures';
import type { MockFixtures } from '../../../test-support/mock-bridge';
import { renderView } from '../../../test-support/render';
import { useUiStore } from '../../store/ui-store';
import { WorkingTreeInlinePanel } from './graph-inline-panels';

/**
 * Migrated from `e2e/focus-return.spec.ts` (Phase 116 Theme C, wave C7b): where focus goes when an
 * overlay closes (Phase 68). Each case is the e2e shape: focus a known trigger, open the overlay
 * from it, dismiss, assert the SAME element has focus again (`document.activeElement`), through
 * the real `useFocusTrap`, `ContextMenu`, `MultiSelectMenu` and `DialogHost`. A Playwright click
 * focuses its target, `fireEvent.click` does not, so each trigger is `focus()`ed first. The
 * browser-launcher case stays in Playwright: its toggle is the status bar's and its launcher is
 * mounted by `App`, which no jsdom harness mounts.
 */

const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

afterEach(() => {
  cleanup();
  useUiStore.setState({ graphSelection: null });
});

describe('focus returns to the trigger when the overlay closes', () => {
  const openGraph = () =>
    renderView(<GraphView />, {
      fixtures,
      uiState: { selectedRepoId: 'repo-1', activeView: 'graph', graphSelection: null },
    });

  const row = () => {
    const found = screen
      .getAllByRole('row')
      .find((candidate) => (candidate.textContent ?? '').includes('feat(phase-11)'));
    if (!found) throw new Error('no commit row');
    return found;
  };

  it('the stash dialog hands focus back to the heading action', async () => {
    const data: MockFixtures = {
      ...fixtures,
      statusEntries: [
        {
          path: 'src/a.ts',
          origPath: null,
          staged: 'unmodified',
          unstaged: 'modified',
          conflicted: false,
          similarity: null,
        },
      ],
    };
    renderView(<WorkingTreeInlinePanel active onClose={() => {}} />, {
      fixtures: data,
      uiState: {
        selectedRepoId: 'repo-1',
        selectedWorktreePath: '/tmp/midnite-studio',
        activeView: 'graph',
      },
    });

    await screen.findByRole('heading', { name: 'Changes' });
    const panel = screen.getByTestId('working-tree-inline-panel');
    const action = within(panel).getByRole('button', { name: 'Stash changes' });
    action.focus();
    fireEvent.click(action);
    await screen.findByRole('dialog', { name: 'Stash changes' });

    escape();

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Stash changes' })).toBeNull());
    expect(document.activeElement).toBe(action);
  });

  it('a context menu takes focus on open and returns the row on Escape', async () => {
    openGraph();
    await waitFor(() => row());

    const target = row();
    target.focus();
    fireEvent.click(target);
    fireEvent.contextMenu(target);

    const menu = await screen.findByRole('menu');
    expect(menu.textContent).toContain('Create branch here');

    // Focus is on a row of the menu, not its container.
    await waitFor(() => expect(menu.contains(document.activeElement)).toBe(true));
    expect(document.activeElement?.getAttribute('role')).toBe('menuitem');

    // Arrow keys move within the menu.
    const firstLabel = document.activeElement?.textContent;
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    await waitFor(() => expect(document.activeElement?.textContent).not.toBe(firstLabel));

    escape();

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(document.activeElement).toBe(row());
  });

  it('the author filter hands focus back to its trigger', async () => {
    openGraph();
    const trigger = await screen.findByRole('button', { name: /All authors/ });
    trigger.focus();
    fireEvent.click(trigger);
    await screen.findByRole('listbox');

    act(() => escape());

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });
});
