import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fixtures } from '../../../test-support/fixtures';
import { renderView } from '../../../test-support/render';
import { useUiStore } from '../../store/ui-store';
import { ActivityToggle } from '../status-bar/activity-toggle';
import { CommitActivityPanel } from './commit-activity-panel';

/**
 * Twin of the two e2e tests left in `activity-timeline.spec.ts` (Phase 82 Theme C wave 7): the
 * status-bar toggle raises and lowers the panel, vertical by default, and the toggle command the
 * global chord dispatches does the same. The chord's own binding and dispatch are
 * `use-command-handlers.test.ts`'s (`activity.toggle`).
 */

const nowS = Math.floor(Date.now() / 1000);
const seeded = {
  ...fixtures,
  stats: { timeline: [{ sha: 'a'.repeat(40), at: nowS, additions: 12, deletions: 3 }], commitsScanned: 1 },
};

beforeEach(() => {
  renderView(
    <>
      <ActivityToggle />
      <CommitActivityPanel slot="right" />
    </>,
    {
      fixtures: seeded,
      uiState: {
        selectedRepoId: 'repo-1',
        activityTimelineOpen: false,
        activityTimelineOrientation: 'vertical',
      },
    },
  );
});

afterEach(cleanup);

describe('the activity timeline toggle and the panel it raises', () => {
  it('the status-bar toggle raises the panel, vertical by default, and lowers it again', async () => {
    expect(screen.queryByTestId('commit-activity-panel')).toBeNull();

    fireEvent.click(screen.getByTestId('activity-toggle'));
    const panel = screen.getByTestId('commit-activity-panel');
    // Vertical orientation = the axes swapped in the viewBox.
    expect((await screen.findByTestId('commit-activity-chart')).getAttribute('viewBox')).toBe('0 0 32 100');
    expect(panel).toBeTruthy();
    expect(screen.getByTestId('activity-toggle').getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByTestId('activity-toggle'));
    expect(screen.queryByTestId('commit-activity-panel')).toBeNull();
  });

  it('the store action the chord dispatches toggles the same panel', () => {
    useUiStore.getState().toggleActivityTimeline();
    expect(useUiStore.getState().activityTimelineOpen).toBe(true);
    useUiStore.getState().toggleActivityTimeline();
    expect(useUiStore.getState().activityTimelineOpen).toBe(false);
  });
});
