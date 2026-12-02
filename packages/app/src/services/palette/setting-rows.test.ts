// vitest/jsdom: rows, store writes and toasts are logic; nothing here needs a real browser.
import { resetSettingUndoForTest, useToastStore } from '@midnite/studio-frame';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import '../../../test-support/install-companion-host';
import { readSetting } from '../../features/settings/setting-apply';
import { LIVE_SETTING_SPECS } from '../../features/settings/setting-registry';
import { useUiStore } from '../../store/ui-store';
import { createSettingsSource } from './providers';
import { scorePaletteItem } from './source';
import { settingRows, type SettingRowDeps } from './setting-rows';

const reveal = vi.fn<SettingRowDeps['reveal']>(async () => 'revealed');
const show = vi.fn<SettingRowDeps['show']>(async () => 'revealed');
const deps = (): SettingRowDeps => ({ specs: LIVE_SETTING_SPECS, read: readSetting, reveal, show });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const toasts = () => useToastStore.getState().toasts;

beforeEach(() => {
  useUiStore.setState({
    screensaverLocked: false,
    terminalFontSize: 13,
    skillExecutionMode: 'interactive',
    allowForceWithLease: false,
    companionMusicOffer: true,
  });
  resetSettingUndoForTest();
  useToastStore.getState().clearToasts();
  reveal.mockClear();
  show.mockClear();
});

describe('settings palette rows (Phase 114 Theme F)', () => {
  it('adds nothing for an empty or verb-only query, so the existing palette is unchanged', () => {
    expect(createSettingsSource(vi.fn()).items()).toEqual([]);
    expect(settingRows('', vi.fn(), deps())).toEqual([]);
    expect(settingRows('set', vi.fn(), deps())).toEqual([]);
    expect(settingRows('toggle the', vi.fn(), deps())).toEqual([]);
    // A bare noun lists what it always did.
    expect(settingRows('terminal', vi.fn(), deps())).toEqual([]);
  });

  it('offers a number its value inline, and reveals then writes it as `palette`', async () => {
    const onSelect = vi.fn();
    const rows = settingRows('set terminal font size 16', onSelect, deps());
    const row = rows.find((r) => r.id === 'setting:set:terminalFontSize:16');
    expect(row).toBeDefined();
    expect(row?.label).toMatch(/^Set Font size to /);
    row?.run();
    expect(onSelect).toHaveBeenCalled();
    await flush();
    expect(reveal).toHaveBeenCalledWith({ key: 'terminalFontSize', value: 16 });
    expect(useUiStore.getState().terminalFontSize).toBe(16);
    expect(toasts().at(-1)).toMatchObject({ status: 'success', action: { label: 'Undo' } });
    toasts().at(-1)?.action?.onAction();
    expect(useUiStore.getState().terminalFontSize).toBe(13);
  });

  it('offers no number row for a value outside the spec range', () => {
    const rows = settingRows('set terminal font size 99', vi.fn(), deps());
    expect(rows.find((r) => r.id.startsWith('setting:set:terminalFontSize:'))).toBeUndefined();
    expect(rows.find((r) => r.id === 'setting:show:terminalFontSize')).toBeDefined();
  });

  it('gives a switch one Toggle row that flips the current value', async () => {
    const rows = settingRows('toggle music offer', vi.fn(), deps());
    const row = rows.find((r) => r.id === 'setting:toggle:companionMusicOffer');
    expect(row?.label).toMatch(/^Toggle /);
    row?.run();
    await flush();
    expect(useUiStore.getState().companionMusicOffer).toBe(false);
  });

  it('never offers a row that writes a never-tier setting', () => {
    const rows = settingRows('force push', vi.fn(), deps());
    expect(rows.filter((r) => r.id.includes('allowForceWithLease'))).toEqual([]);
    const neverKeys = LIVE_SETTING_SPECS.filter((s) => s.tier === 'never').map((s) => s.key);
    for (const key of neverKeys) {
      const spec = LIVE_SETTING_SPECS.find((s) => s.key === key)!;
      expect(settingRows(`set ${spec.label}`, vi.fn(), deps()).filter((r) => r.id.includes(`:${key}`))).toEqual([]);
    }
  });

  it('asks before writing a confirm-tier setting, and writes it only on the yes', async () => {
    const rows = settingRows('set execution mode headless', vi.fn(), deps());
    const row = rows.find((r) => r.id === 'setting:set:skillExecutionMode:headless');
    expect(row).toBeDefined();
    row?.run();
    await flush();
    expect(useUiStore.getState().skillExecutionMode).toBe('interactive');
    const ask = toasts().at(-1);
    expect(ask).toMatchObject({ status: 'warning', action: { label: 'Yes, change it' } });
    ask?.action?.onAction();
    await flush();
    expect(useUiStore.getState().skillExecutionMode).toBe('headless');
  });

  it('writes nothing and says why while the screen is locked', async () => {
    useUiStore.setState({ screensaverLocked: true });
    settingRows('toggle music offer', vi.fn(), deps()).find((r) => r.id === 'setting:toggle:companionMusicOffer')?.run();
    await flush();
    expect(useUiStore.getState().companionMusicOffer).toBe(true);
    expect(toasts().at(-1)?.status).toBe('warning');
  });

  it('only shows the control for a text or list setting, writing nothing', async () => {
    const textSpec = LIVE_SETTING_SPECS.find((s) => s.tier !== 'never' && s.page !== null && (s.value.kind === 'text' || s.value.kind === 'list'));
    if (textSpec === undefined) return;
    const row = settingRows(`set ${textSpec.label}`, vi.fn(), deps()).find((r) => r.id === `setting:show:${textSpec.key}`);
    expect(row).toBeDefined();
    const before = readSetting(textSpec.key);
    row?.run();
    await flush();
    expect(show).toHaveBeenCalledWith(textSpec.key);
    expect(reveal).not.toHaveBeenCalled();
    expect(readSetting(textSpec.key)).toEqual(before);
  });

  it('scores below a views row for the same text', () => {
    const row = settingRows('set terminal font size 16', vi.fn(), deps()).find((r) => r.id === 'setting:set:terminalFontSize:16')!;
    const asSetting = scorePaletteItem(row, 'font size', 'setting-values')!;
    const asViews = scorePaletteItem(row, 'font size', 'views')!;
    expect(asSetting.score).toBeLessThan(asViews.score);
  });
});
