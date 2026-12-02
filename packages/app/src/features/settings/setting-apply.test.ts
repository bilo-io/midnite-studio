import { COMPANION_SETTING_KEYS, NAV_VISIBILITY_SETTING_VIEWS } from '@midnite/studio-shared';
import { resetSettingUndoForTest, SETTING_UNDO_WINDOW_MS } from '@midnite/studio-frame';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { undoLastCompanionSetting } from '@midnite/studio-feature-companion/renderer';

import { useUiStore } from '../../store/ui-store';
import '../../../test-support/install-companion-host';
import { settingSpecFor } from './setting-registry';
import { applySetting, applySettings, lastSettingChange, previewSetting, undoLastSetting } from './setting-apply';

const [view] = NAV_VISIBILITY_SETTING_VIEWS[0]!;
const [otherView] = NAV_VISIBILITY_SETTING_VIEWS[1]!;

beforeEach(() => {
  useUiStore.setState({
    screensaverLocked: false,
    editorFontSize: 13,
    skillExecutionMode: 'interactive',
    allowForceWithLease: false,
    navVisibility: { [otherView]: false },
    companionMusicOffer: true,
    companionNames: ['Companion'],
  });
  resetSettingUndoForTest();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('applySetting (Phase 114 Theme B)', () => {
  it('writes a direct ui key from voice and takes the undo slot', () => {
    expect(applySetting({ key: 'editorFontSize', value: 16 }, 'voice')).toMatchObject({
      ok: true,
      previous: 13,
      next: 16,
      tier: 'direct',
    });
    expect(useUiStore.getState().editorFontSize).toBe(16);
    expect(lastSettingChange()).toMatchObject({ keys: ['editorFontSize'], previous: { editorFontSize: 13 }, source: 'voice' });
  });

  it('refuses a never-tier key from voice and mcp, but the page may write it', () => {
    for (const source of ['voice', 'mcp', 'palette'] as const) {
      expect(applySetting({ key: 'allowForceWithLease', value: true }, source)).toMatchObject({ ok: false, reason: 'never' });
    }
    expect(useUiStore.getState().allowForceWithLease).toBe(false);
    expect(applySetting({ key: 'allowForceWithLease', value: true }, 'page')).toMatchObject({ ok: true });
    expect(useUiStore.getState().allowForceWithLease).toBe(true);
  });

  it('asks the palette for a yes on a confirm-tier key, then writes it once confirmed', () => {
    expect(applySetting({ key: 'skillExecutionMode', value: 'headless' }, 'palette')).toMatchObject({
      ok: false,
      reason: 'confirm',
    });
    expect(useUiStore.getState().skillExecutionMode).toBe('interactive');
    expect(applySetting({ key: 'skillExecutionMode', value: 'headless', confirmed: true }, 'palette')).toMatchObject({
      ok: true,
      tier: 'confirm',
    });
    expect(useUiStore.getState().skillExecutionMode).toBe('headless');
  });

  it('merges a sub-key leaf into its map and never replaces the map', () => {
    expect(applySetting({ key: `navVisibility.${view}`, value: false }, 'voice')).toMatchObject({ ok: true, previous: true });
    expect(useUiStore.getState().navVisibility).toEqual({ [otherView]: false, [view]: false });
  });

  it('refuses every source while the screen is locked', () => {
    useUiStore.setState({ screensaverLocked: true });
    for (const source of ['voice', 'mcp', 'palette', 'page'] as const) {
      expect(applySetting({ key: 'editorFontSize', value: 16 }, source)).toMatchObject({ ok: false, reason: 'locked' });
    }
    expect(useUiStore.getState().editorFontSize).toBe(13);
    expect(lastSettingChange()).toBeNull();
  });

  it('refuses a key the registry does not know as unknown', () => {
    expect(applySetting({ key: 'notASetting', value: 1 }, 'voice')).toMatchObject({ ok: false, reason: 'unknown' });
  });

  it('refuses a value outside the spec as invalid', () => {
    expect(applySetting({ key: 'editorFontSize', value: 400 }, 'voice')).toMatchObject({ ok: false, reason: 'invalid' });
    expect(applySetting({ key: 'skillExecutionMode', value: 'sideways', confirmed: true }, 'voice')).toMatchObject({
      ok: false,
      reason: 'invalid',
    });
  });

  it('previews without writing', () => {
    expect(previewSetting({ key: 'editorFontSize', value: 20 }, 'voice')).toMatchObject({ ok: true, next: 20 });
    expect(useUiStore.getState().editorFontSize).toBe(13);
    expect(lastSettingChange()).toBeNull();
  });

  it('a batch is one undo step, and writes nothing if any change is refused', () => {
    expect(
      applySettings(
        [
          { key: 'editorFontSize', value: 18 },
          { key: 'allowForceWithLease', value: true },
        ],
        'voice',
      ),
    ).toMatchObject({ ok: false, reason: 'never' });
    expect(useUiStore.getState().editorFontSize).toBe(13);

    applySettings(
      [
        { key: 'editorFontSize', value: 18 },
        { key: `navVisibility.${view}`, value: false },
      ],
      'mcp',
    );
    expect(undoLastSetting()).toMatchObject({ ok: true, source: 'mcp' });
    expect(useUiStore.getState().editorFontSize).toBe(13);
    expect(useUiStore.getState().navVisibility).toEqual({ [otherView]: false, [view]: true });
  });

  it('undo covers the last change across keys, once, within sixty seconds', () => {
    vi.useFakeTimers();
    applySetting({ key: 'editorFontSize', value: 16 }, 'voice');
    applySetting({ key: `navVisibility.${view}`, value: false }, 'voice');

    expect(undoLastSetting()).toMatchObject({ ok: true, keys: [`navVisibility.${view}`] });
    expect(useUiStore.getState().editorFontSize).toBe(16);
    expect(undoLastSetting()).toEqual({ ok: false, reason: 'nothing' });

    applySetting({ key: 'editorFontSize', value: 20 }, 'voice');
    vi.advanceTimersByTime(SETTING_UNDO_WINDOW_MS + 1);
    expect(undoLastSetting()).toEqual({ ok: false, reason: 'expired' });
  });

  it('a change that changes nothing leaves the undo slot alone', () => {
    applySetting({ key: 'editorFontSize', value: 13 }, 'voice');
    expect(lastSettingChange()).toBeNull();
  });

  it('writes a companion-storage key through the companion adapter, guards included', () => {
    expect(applySetting({ key: 'companionMusicOffer', value: false }, 'voice')).toMatchObject({ ok: true, previous: true });
    expect(useUiStore.getState().companionMusicOffer).toBe(false);
    expect(applySetting({ key: 'companionNames', value: [] }, 'page')).toMatchObject({ ok: false, reason: 'guard' });
    expect(useUiStore.getState().companionNames).toEqual(['Companion']);
  });

  it('one slot across stores: the companion\'s "undo that" undoes a ui change, and vice versa', () => {
    applySetting({ key: 'editorFontSize', value: 16 }, 'voice');
    expect(undoLastCompanionSetting()).toMatchObject({ ok: true, keys: ['editorFontSize'] });
    expect(useUiStore.getState().editorFontSize).toBe(13);

    applySetting({ key: 'companionMusicOffer', value: false }, 'mcp');
    expect(undoLastSetting()).toMatchObject({ ok: true, keys: ['companionMusicOffer'], source: 'mcp' });
    expect(useUiStore.getState().companionMusicOffer).toBe(true);
  });

  it('every Phase 109 companion key resolves to a companion-storage spec, so the page can move onto applySetting', () => {
    for (const key of COMPANION_SETTING_KEYS) {
      expect(settingSpecFor(key)?.storage, key).toBe('companion');
    }
  });
});
