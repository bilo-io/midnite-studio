import { COMPANION_SETTING_KEYS, CompanionIntentSchema, NAV_VISIBILITY_SETTING_VIEWS } from '@midnite/studio-shared';
import { resetSettingUndoForTest, settingChangedAt, SETTING_UNDO_WINDOW_MS } from '@midnite/studio-frame';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { undoLastCompanionSetting } from '@midnite/studio-feature-companion/renderer';

import { useUiStore } from '../../store/ui-store';
import '../../../test-support/install-companion-host';
import { LIVE_SETTING_SPECS, settingSpecFor, settingTryHints } from './setting-registry';
import { applySetting, applySettings, lastSettingChange, previewSetting, readSetting, undoLastSetting } from './setting-apply';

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
    // The map is sparse: undoing a hide deletes the leaf, as `setNavViewVisible(view, true)` does.
    expect(useUiStore.getState().navVisibility).toEqual({ [otherView]: false });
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

  it('showing a view on the sparse nav map deletes its leaf, and hide-then-undo ends at {}', () => {
    useUiStore.setState({ navVisibility: {} });
    applySetting({ key: `navVisibility.${view}`, value: false }, 'voice');
    expect(useUiStore.getState().navVisibility).toEqual({ [view]: false });
    undoLastSetting();
    expect(useUiStore.getState().navVisibility).toEqual({});

    useUiStore.setState({ navVisibility: { [view]: false } });
    applySetting({ key: `navVisibility.${view}`, value: true }, 'voice');
    expect(useUiStore.getState().navVisibility).toEqual({});
  });

  it('a new primary agent drops the profile pick, as setPrimaryAgent does, and undo brings it back', () => {
    useUiStore.setState({ primaryAgent: 'claude', primaryAgentProfileId: 'p1' });
    expect(applySetting({ key: 'primaryAgent', value: 'codex' }, 'voice')).toMatchObject({ ok: true });
    expect(useUiStore.getState()).toMatchObject({ primaryAgent: 'codex', primaryAgentProfileId: null });
    undoLastSetting();
    expect(useUiStore.getState()).toMatchObject({ primaryAgent: 'claude', primaryAgentProfileId: 'p1' });
  });

  describe('bridge side effects of store actions', () => {
    const setSpellcheck = vi.fn();
    const setSiteSafety = vi.fn();
    beforeEach(() => {
      setSpellcheck.mockReset();
      setSiteSafety.mockReset();
      (window as unknown as { midniteStudio: unknown }).midniteStudio = { browser: { setSpellcheck, setSiteSafety } };
      useUiStore.setState({ browserSpellcheck: false, browserAllowSiteProceed: false });
    });
    afterEach(() => {
      delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
    });

    it('spellcheck tells main, on the write and on undo', () => {
      applySetting({ key: 'browserSpellcheck', value: true }, 'voice');
      expect(setSpellcheck).toHaveBeenLastCalledWith({ enabled: true });
      undoLastSetting();
      expect(setSpellcheck).toHaveBeenLastCalledWith({ enabled: false });
    });

    it('proceed past site warnings is never voice/MCP/palette-writable; a page write re-sends the site-safety policy', () => {
      for (const source of ['voice', 'mcp', 'palette'] as const) {
        expect(applySetting({ key: 'browserAllowSiteProceed', value: true }, source)).toMatchObject({ ok: false, reason: 'never' });
      }
      expect(setSiteSafety).not.toHaveBeenCalled();
      applySetting({ key: 'browserAllowSiteProceed', value: true }, 'page');
      expect(setSiteSafety).toHaveBeenCalledWith({
        allowProceed: true,
        feeds: useUiStore.getState().browserReputationFeeds,
      });
    });
  });

  it('loosening a privacy or security switch needs a yes; tightening it is direct', () => {
    useUiStore.setState({ confineNewSessions: false, readAgentHistory: true });
    expect(applySetting({ key: 'browserPrivacy.blockTrackers', value: false }, 'mcp')).toMatchObject({ ok: false, reason: 'confirm' });
    expect(applySetting({ key: 'browserDownloads.enabled', value: true }, 'voice')).toMatchObject({ ok: false, reason: 'confirm' });
    expect(applySetting({ key: 'confineNewSessions', value: true }, 'voice')).toMatchObject({ ok: true, tier: 'direct' });
    expect(applySetting({ key: 'readAgentHistory', value: false }, 'voice')).toMatchObject({ ok: true, tier: 'direct' });
  });

  it('a number off its step is invalid, and every ui number default is on its own grid', () => {
    expect(applySetting({ key: 'editorFontSize', value: 13.5 }, 'voice')).toMatchObject({ ok: false, reason: 'invalid' });
    for (const spec of LIVE_SETTING_SPECS) {
      if (spec.storage !== 'ui' || spec.value.kind !== 'number' || spec.default === null) continue;
      expect(previewSetting({ key: spec.key, value: spec.default }, 'page'), spec.key).toMatchObject({ ok: true });
    }
  });
});

describe('Phase 114 Theme D — reads, recency and hints', () => {
  it('reads a key, a sparse sub-key and a companion key through their adapters', () => {
    expect(readSetting('editorFontSize')).toBe(13);
    expect(readSetting(`navVisibility.${view}`)).toBe(true);
    expect(readSetting(`navVisibility.${otherView}`)).toBe(false);
    expect(readSetting('companionNames')).toEqual(['Companion']);
    expect(readSetting('notASetting')).toBeUndefined();
  });

  it('lets the intent schema name a feature-owned setting from the live registry', () => {
    const optimizer = LIVE_SETTING_SPECS.find((spec) => spec.key === 'optimizerEnabled');
    expect(optimizer).toBeDefined();
    expect(CompanionIntentSchema.safeParse({ kind: 'setting', key: 'optimizerEnabled', value: true }).success).toBe(true);
  });

  it('remembers when each key last changed, from any source', () => {
    expect(settingChangedAt('editorFontSize')).toBeNull();
    applySetting({ key: 'editorFontSize', value: 16 }, 'page');
    expect(settingChangedAt('editorFontSize')).toEqual(expect.any(Number));
  });

  it('builds a page\'s Try hints from its non-never specs\' examples', () => {
    const hints = settingTryHints('terminal');
    expect(hints.length).toBeGreaterThan(0);
    expect(hints.length).toBeLessThanOrEqual(2);
    expect(settingTryHints('gitSafety').some((hint) => /force/i.test(hint))).toBe(false);
    // The grammar's own phrases come first: Terminal's spoken-grammar example leads its hints.
    expect(settingTryHints('terminal')[0]).toBe(settingSpecFor('terminalFontSize')?.example);
  });
});

describe('navVisibility through the one setter', () => {
  beforeEach(() => useUiStore.setState({ navVisibility: {} }));
  const set = (key: string, value: boolean) => applySetting({ key: `navVisibility.${key}`, value }, 'voice');

  it('hides a whole module by its view key and shows it again with the row choices kept', () => {
    set('media/doc', false);
    expect(set('media', false)).toMatchObject({ ok: true, previous: true });
    expect(readSetting('navVisibility.media/audio')).toBe(false);
    set('media', true);
    expect(useUiStore.getState().navVisibility).toEqual({ 'media/doc': false });
  });

  it('reads a module as hidden once every row is off, and "show" brings it back', () => {
    for (const tab of ['today', 'biometrics', 'nutrition', 'workouts', 'progress']) set(`health/${tab}`, false);
    expect(readSetting('navVisibility.health')).toBe(false);
    expect(set('health', true)).toMatchObject({ ok: true, previous: false });
    expect(useUiStore.getState().navVisibility).toEqual({});
  });

  it('turning one row of a hidden module on shows that row only, and undo puts it back', () => {
    useUiStore.setState({ navVisibility: { media: false } });
    set('media/image', true);
    expect(readSetting('navVisibility.media/image')).toBe(true);
    expect(readSetting('navVisibility.media/audio')).toBe(false);
    undoLastSetting();
    expect(readSetting('navVisibility.media/image')).toBe(false);
    expect(readSetting('navVisibility.media')).toBe(false);
  });
});
