import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ResourceRef } from '@midnite/studio-shared';

import type { RevealOutcome } from './reveal/reveal';
import {
  revealSettingChange,
  revealSettingControl,
  SETTING_REVEAL_WAIT_MS,
  type SettingRevealDeps,
} from './settings-reveal';
import type { CompanionSettingResult } from './settings-apply';

/**
 * Phase 114 Theme C — the reveal that runs before a voice or MCP change is written. Over fake
 * seams: the live wiring (the engine, the DOM) is `reveal.test.ts`'s and `tools.test.ts`'s.
 */

afterEach(() => vi.useRealTimers());

const OK: RevealOutcome = { ok: true, did: 'revealed', label: 'companion settings, voice' };

function setup(over: Partial<SettingRevealDeps> = {}) {
  const reveal = vi.fn<SettingRevealDeps['reveal']>(async () => OK);
  const deps: SettingRevealDeps = {
    specFor: (key) =>
      ({
        companionVolume: { key, page: 'companion', section: 'voice' },
        editorFontSize: { key, page: null, noControl: true },
        'navVisibility.media': { key, page: 'sidebar' },
      })[key] as ReturnType<SettingRevealDeps['specFor']>,
    reveal,
    onScreen: () => false,
    ...over,
  };
  return { deps, reveal };
}

describe('revealSettingControl', () => {
  it('opens the page and section and names the control, as the companion', async () => {
    const { deps, reveal } = setup();
    await expect(revealSettingControl('companionVolume', { source: 'voice' }, deps)).resolves.toBe('revealed');
    expect(reveal).toHaveBeenCalledWith({ kind: 'setting', page: 'companion', section: 'voice', key: 'companionVolume' }, 'companion');
  });

  it('reveals as `mcp` for an agent, and leaves the section off when the spec has none', async () => {
    const { deps, reveal } = setup();
    await revealSettingControl('navVisibility.media', { source: 'mcp' }, deps);
    expect(reveal).toHaveBeenCalledWith({ kind: 'setting', page: 'sidebar', key: 'navVisibility.media' } satisfies ResourceRef, 'mcp');
  });

  it('skips the reveal when asked to do it quietly', async () => {
    const { deps, reveal } = setup();
    await expect(revealSettingControl('companionVolume', { source: 'voice', quietly: true }, deps)).resolves.toBe('quietly');
    expect(reveal).not.toHaveBeenCalled();
  });

  it('skips a spec with no control, and a key with no spec', async () => {
    const { deps, reveal } = setup();
    await expect(revealSettingControl('editorFontSize', { source: 'voice' }, deps)).resolves.toBe('no-control');
    await expect(revealSettingControl('nonsense', { source: 'voice' }, deps)).resolves.toBe('no-control');
    expect(reveal).not.toHaveBeenCalled();
  });

  it('skips a control that is already on screen', async () => {
    const { deps, reveal } = setup({ onScreen: (key) => key === 'companionVolume' });
    await expect(revealSettingControl('companionVolume', { source: 'voice' }, deps)).resolves.toBe('on-screen');
    expect(reveal).not.toHaveBeenCalled();
  });

  it('reports a refused reveal (a locked screen, an unsaved-file dialog) without throwing', async () => {
    const { deps } = setup({ reveal: async () => ({ ok: false, reason: 'locked', say: 'The screen is locked.' }) });
    await expect(revealSettingControl('companionVolume', { source: 'voice' }, deps)).resolves.toBe('failed');
  });

  it('reports a reveal that throws without throwing', async () => {
    const { deps } = setup({ reveal: async () => Promise.reject(new Error('boom')) });
    await expect(revealSettingControl('companionVolume', { source: 'mcp' }, deps)).resolves.toBe('failed');
  });

  it('gives up waiting for the ring after the bound, so the change can apply anyway', async () => {
    vi.useFakeTimers();
    const { deps } = setup({ reveal: () => new Promise<RevealOutcome>(() => {}) });
    const settled = vi.fn();
    const pending = revealSettingControl('companionVolume', { source: 'voice' }, deps).then(settled);
    await vi.advanceTimersByTimeAsync(SETTING_REVEAL_WAIT_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(settled).toHaveBeenCalledWith('timeout');
  });
});

describe('revealSettingChange', () => {
  const change = { key: 'companionVolume' as const, value: 0.8 };
  const accepted: CompanionSettingResult = { ok: true, key: 'companionVolume', previous: 0.5, next: 0.8, tier: 'direct' } as never;

  it('reveals a change the setter would accept and that moves the value', async () => {
    const { deps, reveal } = setup();
    await expect(revealSettingChange(change, 'voice', false, () => accepted, deps)).resolves.toBe('revealed');
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it('shows nothing for a refusal', async () => {
    const { deps, reveal } = setup();
    const refused = { ok: false, key: 'companionVolume', reason: 'never', message: 'No.' } as never;
    await expect(revealSettingChange(change, 'voice', false, () => refused, deps)).resolves.toBe('refused');
    expect(reveal).not.toHaveBeenCalled();
  });

  it('shows nothing when the value would not change', async () => {
    const { deps, reveal } = setup();
    const same = { ok: true, key: 'companionVolume', previous: 0.8, next: 0.8, tier: 'direct' } as never;
    await expect(revealSettingChange(change, 'mcp', false, () => same, deps)).resolves.toBe('unchanged');
    expect(reveal).not.toHaveBeenCalled();
  });

  it('previews as confirmed, so a confirm-tier change is still shown after its yes', async () => {
    const { deps } = setup();
    const preview = vi.fn(() => accepted);
    await revealSettingChange(change, 'voice', false, preview, deps);
    expect(preview).toHaveBeenCalledWith({ ...change, confirmed: true }, 'voice');
  });
});
