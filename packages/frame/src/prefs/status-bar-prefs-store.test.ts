import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  STATUS_BAR_ALWAYS_ON_RIGHT_IDS,
  defaultRightItemVisible,
  defaultSuitePrefs,
  resolveSuitePrefs,
} from '@midnite/studio-shared';

import {
  isRightStatusSegmentVisible,
  useStatusBarPrefsStore,
} from './status-bar-prefs-store';

describe('status bar prefs store', () => {
  beforeEach(() => {
    useStatusBarPrefsStore.setState({ rightItems: {} });
    localStorage.clear();
  });
  afterEach(() => localStorage.clear());

  it('defaults statusBar group in suite-prefs with empty rightItems', () => {
    expect(defaultSuitePrefs().statusBar).toEqual({ rightItems: {} });
    expect(resolveSuitePrefs({}).prefs.statusBar).toEqual({ rightItems: {} });
  });

  it('treats monitor as opt-out (on by default) and all other configurable right items as opt-in (off by default)', () => {
    expect(defaultRightItemVisible('monitor')).toBe(true);
    expect(defaultRightItemVisible('finance')).toBe(false);
    expect(defaultRightItemVisible('test-verdict')).toBe(false);
    expect(defaultRightItemVisible('checks-verdict')).toBe(false);
    expect(defaultRightItemVisible('liveness')).toBe(false);
    expect(defaultRightItemVisible('app-update')).toBe(false);
    expect(defaultRightItemVisible('custom-future-item')).toBe(false);
  });

  it('always shows MCP, notifications, and mini-FAB even if overridden to false', () => {
    for (const id of STATUS_BAR_ALWAYS_ON_RIGHT_IDS) {
      expect(isRightStatusSegmentVisible(id, { [id]: false })).toBe(true);
      useStatusBarPrefsStore.getState().setRightItemVisible(id, false);
      expect(useStatusBarPrefsStore.getState().rightItems[id]).toBeUndefined();
    }
  });

  it('toggles monitor off/on and opt-in items on/off', () => {
    const store = useStatusBarPrefsStore.getState();
    store.setRightItemVisible('monitor', false);
    store.setRightItemVisible('finance', true);
    const { rightItems } = useStatusBarPrefsStore.getState();
    expect(isRightStatusSegmentVisible('monitor', rightItems)).toBe(false);
    expect(isRightStatusSegmentVisible('finance', rightItems)).toBe(true);
    expect(isRightStatusSegmentVisible('test-verdict', rightItems)).toBe(false);

    store.resetStatusBarPrefs();
    expect(isRightStatusSegmentVisible('monitor', useStatusBarPrefsStore.getState().rightItems)).toBe(true);
    expect(isRightStatusSegmentVisible('finance', useStatusBarPrefsStore.getState().rightItems)).toBe(false);
  });
});
