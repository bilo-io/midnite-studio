// vitest/jsdom: the frame's status bar as a non-Studio app composes it — the suite segments and nothing of Studio's.
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useStatusBarPrefsStore } from '../../prefs/status-bar-prefs-store';
import type { StatusSegment } from './segments';
import { StatusBar } from './status-bar';
import { suiteSegments, type AppPanels } from './suite-segments';

beforeEach(() => useStatusBarPrefsStore.setState({ rightItems: {} }));
afterEach(cleanup);

const seg = (id: string) =>
  function Segment() {
    return <span data-testid={`seg-${id}`}>{id}</span>;
  };

const ALL: AppPanels = {
  terminal: seg('terminal'),
  palette: seg('palette'),
  monitor: seg('monitor'),
  notifications: seg('notifications'),
  assistant: seg('assistant'),
};

describe('StatusBar under suiteSegments', () => {
  it('renders exactly the five suite segments in a non-Studio app', () => {
    render(<StatusBar segments={suiteSegments(ALL)} />);
    expect(screen.getAllByTestId(/^seg-/).map((el) => el.textContent)).toEqual([
      'terminal',
      'palette',
      'monitor',
      'notifications',
      'assistant',
    ]);
  });

  it('draws the fab at the right end when given one', () => {
    render(<StatusBar segments={suiteSegments({ terminal: ALL.terminal })} fab={<button type="button">fab</button>} />);
    expect(screen.getByTestId('status-bar-fab').textContent).toBe('fab');
    expect(screen.getAllByTestId(/^seg-/)).toHaveLength(1);
  });

  it('keeps MCP, notifications, mini-FAB, and FAB always on; defaults monitor on and other right items off', () => {
    const rightSegments: StatusSegment[] = [
      { id: 'finance', zone: 'right', group: 'repo', priority: 7, label: 'Finance', El: seg('finance') },
      { id: 'test-verdict', zone: 'right', group: 'repo', priority: 30, label: 'Test verdict', El: seg('test-verdict') },
      { id: 'checks-verdict', zone: 'right', group: 'repo', priority: 40, label: 'Checks verdict', El: seg('checks-verdict') },
      { id: 'liveness', zone: 'right', group: 'repo', priority: 41, label: 'Live sync', El: seg('liveness') },
      { id: 'monitor', zone: 'right', group: 'machine', priority: 42, label: 'System monitor', El: seg('monitor') },
      { id: 'mcp-indicator', zone: 'right', group: 'alerts', priority: 44, label: 'MCP server', El: seg('mcp-indicator') },
      { id: 'app-update', zone: 'right', group: 'alerts', priority: 45, label: 'Update', El: seg('app-update') },
      { id: 'notification-bell', zone: 'right', group: 'alerts', priority: 50, label: 'Notifications', El: seg('notification-bell') },
      { id: 'assistant-menu', zone: 'right', group: 'alerts', priority: 60, label: 'Midnyte Assistant', El: seg('assistant-menu') },
    ];

    render(<StatusBar segments={rightSegments} fab={<button type="button">fab</button>} />);
    expect(screen.getAllByTestId(/^seg-/).map((el) => el.textContent)).toEqual([
      'monitor',
      'mcp-indicator',
      'notification-bell',
      'assistant-menu',
    ]);
    expect(screen.getByTestId('status-bar-fab').textContent).toBe('fab');

    act(() => {
      useStatusBarPrefsStore.getState().setRightItemVisible('monitor', false);
      useStatusBarPrefsStore.getState().setRightItemVisible('finance', true);
      useStatusBarPrefsStore.getState().setRightItemVisible('liveness', true);
      useStatusBarPrefsStore.getState().setRightItemVisible('mcp-indicator', false);
      useStatusBarPrefsStore.getState().setRightItemVisible('notification-bell', false);
      useStatusBarPrefsStore.getState().setRightItemVisible('assistant-menu', false);
    });

    expect(screen.getAllByTestId(/^seg-/).map((el) => el.textContent)).toEqual([
      'finance',
      'liveness',
      'mcp-indicator',
      'notification-bell',
      'assistant-menu',
    ]);
    expect(screen.getByTestId('status-bar-fab').textContent).toBe('fab');
  });
});
