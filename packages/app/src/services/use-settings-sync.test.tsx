// vitest/jsdom: the Guard composer's opt-in history switch crosses to main through the settings sync.
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GUARD_HISTORY_SCAN_MODIFIER } from '@midnite/studio-shared';

import { useUiStore } from '../store/ui-store';
import { useSettingsSync } from './use-settings-sync';

type Win = { midniteStudio?: unknown };
let saved: unknown;
const sync = vi.fn();

beforeEach(() => {
  saved = (window as Win).midniteStudio;
  sync.mockClear();
  (window as Win).midniteStudio = {
    ...(saved as object),
    settings: { ...((saved as { settings?: object } | undefined)?.settings ?? {}), sync },
    browser: { ...((saved as { browser?: object } | undefined)?.browser ?? {}), setDownloads: vi.fn(), setPrivacy: vi.fn(), setClipboardWatch: vi.fn() },
  };
  useUiStore.setState({ loopModifierChecks: {}, loopModifierDefaults: {} });
});
afterEach(() => {
  (window as Win).midniteStudio = saved;
});

describe('useSettingsSync — Guard history scan (Phase 122 Theme D)', () => {
  it('is off until the composer switch is on, then follows it', () => {
    renderHook(() => useSettingsSync());
    expect(sync.mock.lastCall?.[0]).toMatchObject({ guardHistoryScan: false });
    act(() => useUiStore.getState().setLoopModifierCheck('guard', GUARD_HISTORY_SCAN_MODIFIER, true));
    expect(sync.mock.lastCall?.[0]).toMatchObject({ guardHistoryScan: true });
    act(() => useUiStore.getState().setLoopModifierCheck('guard', GUARD_HISTORY_SCAN_MODIFIER, false));
    expect(sync.mock.lastCall?.[0]).toMatchObject({ guardHistoryScan: false });
  });

  it('falls back to the saved default when this run has not touched it', () => {
    act(() => useUiStore.getState().setLoopModifierDefault('guard', GUARD_HISTORY_SCAN_MODIFIER, true));
    renderHook(() => useSettingsSync());
    expect(sync.mock.lastCall?.[0]).toMatchObject({ guardHistoryScan: true });
  });
});
