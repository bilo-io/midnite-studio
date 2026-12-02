import type { MidniteStudioBridge } from '@midnite/studio-shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useUiStore } from '../../store/ui-store';
import {
  applyCompanionSetting,
  lastCompanionSettingChange,
  resetCompanionSettingUndoForTest,
  undoLastCompanionSetting,
} from '@midnite/studio-feature-companion/renderer';
import { CompanionPage } from './settings-pages/companion-page';
import '../../../test-support/install-companion-host';

/**
 * Phase 114 Theme B — characterization of today's page writes for the guarded
 * keys (`companionSpeakAloud`, `companionNames`, `companionPersonality`,
 * `companionAboutUser`), written before the page moves onto `applySetting`.
 * Store value, undo slot and refusal must read the same after the move.
 */

vi.mock('@midnite/studio-feature-companion/renderer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@midnite/studio-feature-companion/renderer')>()),
  companionTtsSpeaker: {
    speak: () => Promise.resolve(),
    speakWithEngine: () => Promise.resolve(true),
    cancel: vi.fn(),
    available: true,
    isSpeaking: () => false,
    activeEngine: 'local',
    retryLocalVoice: vi.fn(),
    reloadLocalVoice: vi.fn(),
  },
  refreshMicAvailability: () => Promise.resolve(true),
}));

beforeEach(() => {
  useUiStore.setState({
    companionEnabled: true,
    companionSpeakAloud: true,
    companionNames: ['Companion'],
    companionPersonality: '',
    companionAboutUser: '',
    screensaverLocked: false,
  });
  resetCompanionSettingUndoForTest();
  (window as unknown as { midniteStudio: Partial<MidniteStudioBridge> }).midniteStudio = {
    companion: {
      sttStatus: vi.fn().mockResolvedValue({
        configured: [],
        encryptionAvailable: true,
        implemented: ['whisper-local'],
        localModel: { state: 'ready', reason: null, message: null },
      }),
    },
  } as unknown as Partial<MidniteStudioBridge>;
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
});

describe('guarded page controls today (Phase 114 B characterization)', () => {
  it('Speak aloud off: stored, one page undo step, undo turns it back on', async () => {
    render(<CompanionPage />);
    fireEvent.click(await screen.findByTestId('companion-speak-aloud'));

    expect(useUiStore.getState().companionSpeakAloud).toBe(false);
    expect(lastCompanionSettingChange()).toMatchObject({
      keys: ['companionSpeakAloud'],
      previous: { companionSpeakAloud: true },
      source: 'page',
    });
    expect(undoLastCompanionSetting()).toMatchObject({ ok: true, keys: ['companionSpeakAloud'], source: 'page' });
    expect(useUiStore.getState().companionSpeakAloud).toBe(true);
  });

  it('Personality keeps typed text untrimmed, and keystrokes coalesce into one undo step', async () => {
    render(<CompanionPage />);
    const box = (await screen.findAllByLabelText('Personality')).find((el) => el.tagName === 'TEXTAREA')!;
    fireEvent.change(box, { target: { value: 'Dry ' } });
    fireEvent.change(box, { target: { value: 'Dry and terse' } });

    expect(useUiStore.getState().companionPersonality).toBe('Dry and terse');
    expect(lastCompanionSettingChange()).toMatchObject({
      keys: ['companionPersonality'],
      previous: { companionPersonality: '' },
      source: 'page',
    });
    undoLastCompanionSetting();
    expect(useUiStore.getState().companionPersonality).toBe('');
  });

  it('About me writes through the setter as a page change', async () => {
    render(<CompanionPage />);
    const box = (await screen.findAllByLabelText('About me')).find((el) => el.tagName === 'TEXTAREA')!;
    fireEvent.change(box, { target: { value: 'I ship ' } });

    expect(useUiStore.getState().companionAboutUser).toBe('I ship ');
    expect(lastCompanionSettingChange()).toMatchObject({ keys: ['companionAboutUser'], source: 'page' });
  });

  it('the last name cannot be removed from the page: refused as a guard, store untouched', () => {
    const result = applyCompanionSetting({ key: 'companionNames', value: [] }, 'page');

    expect(result).toMatchObject({ ok: false, key: 'companionNames', reason: 'guard' });
    expect(useUiStore.getState().companionNames).toEqual(['Companion']);
    expect(lastCompanionSettingChange()).toBeNull();
  });

  it('a name change from the page carries the wake-word read-back effect', () => {
    const result = applyCompanionSetting({ key: 'companionNames', value: ['Companion', 'Nova'] }, 'page');

    expect(result).toMatchObject({ ok: true, effect: 'readBackBeforeApply', previous: ['Companion'] });
    expect(useUiStore.getState().companionNames).toEqual(['Companion', 'Nova']);
  });

  it('a guarded page write is refused while locked', () => {
    useUiStore.setState({ screensaverLocked: true });
    expect(applyCompanionSetting({ key: 'companionSpeakAloud', value: false }, 'page')).toMatchObject({
      ok: false,
      reason: 'locked',
    });
    expect(useUiStore.getState().companionSpeakAloud).toBe(true);
  });
});
