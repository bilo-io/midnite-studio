import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ResourceRef } from '@midnite/studio-shared';

import type { RevealOutcome } from './reveal/reveal';
import {
  acquireSettingTurn,
  applyVoiceChange,
  inSettingOrder,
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
    unsavedFile: () => false,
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

  it('skips the reveal while the file editor has unsaved edits, so no Save/Discard dialog is raised', async () => {
    const { deps, reveal } = setup({ unsavedFile: () => true });
    await expect(revealSettingControl('companionVolume', { source: 'voice' }, deps)).resolves.toBe('unsaved');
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

  it('previews the change as given, so an unconfirmed confirm-tier change is not shown before the ask', async () => {
    const { deps, reveal } = setup();
    const preview = vi.fn(() => ({ ok: false, key: 'companionVolume', reason: 'confirm', message: 'Needs a yes.' }) as never);
    await expect(revealSettingChange(change, 'mcp', false, preview, deps)).resolves.toBe('refused');
    expect(preview).toHaveBeenCalledWith(change, 'mcp');
    expect(reveal).not.toHaveBeenCalled();
  });

  it('shows a confirm-tier change once it carries its yes', async () => {
    const { deps, reveal } = setup();
    const confirmed = { ...change, confirmed: true };
    await expect(revealSettingChange(confirmed, 'mcp', false, () => accepted, deps)).resolves.toBe('revealed');
    expect(reveal).toHaveBeenCalledTimes(1);
  });
});

describe('inSettingOrder', () => {
  it('runs tasks one after another, in the order asked, even when an earlier one is slower', async () => {
    const order: string[] = [];
    const gate = new Promise<void>((resolve) => setTimeout(resolve, 20));
    const first = inSettingOrder(async () => {
      await gate;
      order.push('first');
    });
    const second = inSettingOrder(async () => {
      order.push('second');
    });
    await Promise.all([first, second]);
    expect(order).toEqual(['first', 'second']);
  });

  it('keeps going after a task that throws', async () => {
    await expect(inSettingOrder(async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await expect(inSettingOrder(async () => 'next')).resolves.toBe('next');
  });
});

describe('applyVoiceChange', () => {
  const change = { key: 'companionVolume' as const, value: 0.8 };
  const accepted = { ok: true, key: 'companionVolume', previous: 0.5, next: 0.8, tier: 'direct' } as never;

  function setupVoice(over: Partial<Parameters<typeof applyVoiceChange<string>>[0]> = {}) {
    const events: string[] = [];
    let endSpeech: () => void = () => undefined;
    const speech = new Promise<void>((resolve) => {
      endSpeech = resolve;
    });
    const args = {
      change,
      quietly: true,
      aborted: () => false,
      onAbort: () => 'aborted',
      write: () => {
        events.push('write');
        return accepted;
      },
      announce: async (write: (c: typeof change, s: 'voice') => never) => {
        write(change, 'voice');
        events.push('speaking');
        await speech;
        events.push('spoken');
        return 'done';
      },
      ...over,
    } as Parameters<typeof applyVoiceChange<string>>[0];
    return { args, events, endSpeech };
  }

  it('hands the turn on once the write has landed, so the read-back does not block the next change', async () => {
    const { args, events, endSpeech } = setupVoice();
    const voice = applyVoiceChange(args);
    const next = inSettingOrder(async () => {
      events.push('next change');
    });
    await next;
    // The sentence is still being spoken, and the next change has already run.
    expect(events).toEqual(['write', 'speaking', 'next change']);
    endSpeech();
    await expect(voice).resolves.toBe('done');
    expect(events.at(-1)).toBe('spoken');
  });

  it('writes nothing, and hands the turn on, when the turn was interrupted during the reveal', async () => {
    const { args, events } = setupVoice({ aborted: () => true });
    await expect(applyVoiceChange(args)).resolves.toBe('aborted');
    expect(events).toEqual([]);
    await expect(inSettingOrder(async () => 'free')).resolves.toBe('free');
  });

  it('hands the turn on when the announce flow throws before it writes', async () => {
    const { args } = setupVoice({ announce: async () => Promise.reject(new Error('boom')) });
    await expect(applyVoiceChange(args)).rejects.toThrow('boom');
    await expect(inSettingOrder(async () => 'free')).resolves.toBe('free');
  });
});

describe('acquireSettingTurn', () => {
  it('makes the next turn wait for the release', async () => {
    const release = await acquireSettingTurn();
    const order: string[] = [];
    const waiting = inSettingOrder(async () => {
      order.push('second');
    });
    await Promise.resolve();
    expect(order).toEqual([]);
    release();
    await waiting;
    expect(order).toEqual(['second']);
  });
});
