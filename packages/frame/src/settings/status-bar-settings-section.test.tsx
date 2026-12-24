// vitest/jsdom: DOM roles and store transitions for right-side status bar toggles.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  isRightStatusSegmentVisible,
  useStatusBarPrefsStore,
} from '../prefs/status-bar-prefs-store';
import { StatusBarSettingsSection } from './status-bar-settings-section';

beforeEach(() => useStatusBarPrefsStore.setState({ rightItems: {} }));
afterEach(cleanup);

describe('StatusBarSettingsSection', () => {
  it('defaults monitor on and opt-in items off, and updates the store when toggled', () => {
    render(
      <StatusBarSettingsSection
        defaultOpen
        items={[
          { id: 'monitor', label: 'System monitor' },
          { id: 'finance', label: 'Finance' },
        ]}
      />,
    );

    const monitor = screen.getByRole('switch', { name: 'System monitor' }) as HTMLInputElement;
    const finance = screen.getByRole('switch', { name: 'Finance' }) as HTMLInputElement;
    expect(monitor.checked).toBe(true);
    expect(finance.checked).toBe(false);

    fireEvent.click(monitor);
    fireEvent.click(finance);
    const { rightItems } = useStatusBarPrefsStore.getState();
    expect(isRightStatusSegmentVisible('monitor', rightItems)).toBe(false);
    expect(isRightStatusSegmentVisible('finance', rightItems)).toBe(true);
  });

  it('renders nothing when given an empty items list', () => {
    const { container } = render(<StatusBarSettingsSection items={[]} defaultOpen />);
    expect(container.innerHTML).toBe('');
  });
});
