import {
  SETTING_SPECS,
  type CompanionSettingSource,
  type ResourceRef,
  type SettingSpec,
  type SettingsPageId,
} from '@midnite/studio-shared';

import {
  previewCompanionSetting,
  type CompanionSettingChange,
  type CompanionSettingResult,
} from './settings-apply';
import { getCompanionHost } from './host';
import { revealResource, type RevealOutcome } from './reveal/reveal';

/**
 * Phase 114 Theme C — reveal the control, then change it.
 *
 * A change that comes from the voice or an agent opens the settings page, opens the control's
 * section and rings the control before it is written, so the person watches it flip. The reveal
 * is a courtesy and never a gate: it is skipped when nothing can be shown (a `noControl` spec,
 * "quietly", a control already on screen) and abandoned when it fails or takes too long, and the
 * change is applied either way. The setter's own checks still decide whether it is written.
 */

/** How long a change waits for the ring to start before it applies anyway. */
export const SETTING_REVEAL_WAIT_MS = 3000;

export type SettingRevealResult =
  /** The ring started; the change can apply now. */
  | 'revealed'
  /** "Quietly" / "in the background": the caller asked for no reveal. */
  | 'quietly'
  /** The spec has no control to show. */
  | 'no-control'
  /** The control is already visible in the window. */
  | 'on-screen'
  /** The reveal was refused (a locked screen, an unsaved-file dialog) or threw. */
  | 'failed'
  /** The file editor has unsaved edits: a reveal would raise its Save/Discard dialog, so nothing is shown. */
  | 'unsaved'
  /** The ring had not started within {@link SETTING_REVEAL_WAIT_MS}. */
  | 'timeout';

/** Any setter's change: the companion's own, or the app's registry change (Phase 114 Theme D). */
export type RevealableChange = { key: string; value: unknown; confirmed?: boolean };

/** What the reveal reads off a setter's preview. */
export type RevealPreview = { ok: true; previous: unknown; next: unknown } | { ok: false };

/** The seams `revealSettingControl` reads and drives — live by default, faked in `settings-reveal.test.ts`. */
export type SettingRevealDeps = {
  specFor: (key: string) => SettingSpec | undefined;
  reveal: (ref: ResourceRef, caller: 'companion' | 'mcp') => Promise<RevealOutcome>;
  /** True when the control is mounted, visible and inside the viewport. */
  onScreen: (key: string) => boolean;
  /** True when the file editor has unsaved edits or a navigation held behind its Save/Discard dialog. */
  unsavedFile: () => boolean;
};

const SPEC_BY_KEY: ReadonlyMap<string, SettingSpec> = new Map(SETTING_SPECS.map((spec) => [spec.key, spec]));

/** True when the stamped control is mounted, laid out, not inert and inside the viewport and every scroll container around it. */
function controlOnScreen(key: string): boolean {
  for (const el of document.querySelectorAll<HTMLElement>('[data-setting-key]')) {
    if (el.getAttribute('data-setting-key') !== key) continue;
    if (el.closest('[inert]') !== null) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    let top = 0;
    let bottom = window.innerHeight;
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      const overflow = getComputedStyle(parent).overflowY;
      if (overflow !== 'auto' && overflow !== 'scroll' && overflow !== 'hidden' && overflow !== 'clip') continue;
      const box = parent.getBoundingClientRect();
      top = Math.max(top, box.top);
      bottom = Math.min(bottom, box.bottom);
    }
    return rect.bottom > top && rect.top < bottom;
  }
  return false;
}

/** The file editor's own dirty check, through the host; a host without one has nothing unsaved. */
function unsavedFile(): boolean {
  try {
    const host = getCompanionHost();
    return host.hasUnsavedFileNav() || host.hasUnsavedFileEdits?.() === true;
  } catch {
    return false;
  }
}

/**
 * Settings changes land one at a time, in the order they were asked for. A reveal can take seconds,
 * and without this a later change (an agent's, say) could write before an earlier one finished
 * showing, so the undo slot and the read-backs would come out in the wrong order.
 */
let settingQueueTail: Promise<unknown> = Promise.resolve();

/**
 * Wait for this change's turn. Resolves with the `release` that hands the turn on; the holder must
 * call it, once, however it ends. Hold a turn for the reveal and the write only, never for speech.
 */
export async function acquireSettingTurn(): Promise<() => void> {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const previous = settingQueueTail;
  settingQueueTail = held;
  await previous;
  return release;
}

export async function inSettingOrder<T>(task: () => Promise<T>): Promise<T> {
  const release = await acquireSettingTurn();
  try {
    return await task();
  } finally {
    release();
  }
}

/**
 * A voice change: reveal the control, then run the announce flow (`announce`), taking the turn only
 * until the write has landed. The read-back after the write is spoken outside the turn, so a long
 * sentence never holds up the next change. (A mute or a rename speaks *before* its write by design;
 * that sentence is inside the turn, since the write must follow it.) A turn interrupted during the
 * reveal writes nothing: `onAbort` supplies the refusal.
 */
export async function applyVoiceChange<
  R,
  C extends RevealableChange = CompanionSettingChange,
  W = CompanionSettingResult,
>(args: {
  change: C;
  quietly: boolean;
  aborted: () => boolean;
  onAbort: () => R;
  /** The real write. */
  write: (change: C, source: CompanionSettingSource) => W;
  /** Runs the preview, write and read-back, calling the `write` it is given for the write. */
  announce: (write: (change: C, source: CompanionSettingSource) => W) => Promise<R>;
  /**
   * Phase 114 Theme D: the setter's preview for this change — the app's `previewSetting` for a
   * registry key. Absent: the companion's own, as before.
   */
  preview?: (change: C, source: CompanionSettingSource) => RevealPreview;
  deps?: SettingRevealDeps;
}): Promise<R> {
  const release = await acquireSettingTurn();
  let released = false;
  const done = (): void => {
    if (released) return;
    released = true;
    release();
  };
  try {
    await revealSettingChange(
      args.change,
      'voice',
      args.quietly,
      args.preview ?? (previewCompanionSetting as unknown as (change: C, source: CompanionSettingSource) => RevealPreview),
      args.deps,
    );
    if (args.aborted()) return args.onAbort();
    return await args.announce((change, source) => {
      try {
        return args.write(change, source);
      } finally {
        done();
      }
    });
  } finally {
    done();
  }
}

export function liveSettingRevealDeps(): SettingRevealDeps {
  return {
    specFor: (key) => SPEC_BY_KEY.get(key),
    reveal: (ref, caller) => revealResource(ref, { caller }),
    onScreen: controlOnScreen,
    unsavedFile,
  };
}

/** The section the last reveal opened — what "what's in here?" reads first (Phase 114 Theme D). */
let lastRevealed: { page: SettingsPageId; section: string | null; at: number } | null = null;

export function lastRevealedSection(): { page: SettingsPageId; section: string | null; at: number } | null {
  return lastRevealed;
}

/** Tests only. */
export function resetLastRevealedForTest(): void {
  lastRevealed = null;
}

/** How long a reveal stays "the section on screen" for "what's in here?". */
export const LAST_REVEALED_MEMORY_MS = 5 * 60 * 1000;

/**
 * The section "what's in here?" reads on `page` (Phase 114 Theme D): the one the last reveal opened
 * there, if recent, else the first section whose heading is laid out and not scrolled above the top.
 */
export function settingsSectionOnScreen(page: SettingsPageId, now: number = Date.now()): string | null {
  if (lastRevealed !== null && lastRevealed.page === page && now - lastRevealed.at <= LAST_REVEALED_MEMORY_MS) {
    return lastRevealed.section;
  }
  if (typeof document === 'undefined') return null;
  for (const el of document.querySelectorAll<HTMLElement>('[data-settings-section]')) {
    if (el.closest('[inert]') !== null) continue;
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0 || rect.bottom <= 0) continue;
    return el.getAttribute('data-settings-section');
  }
  return null;
}

/**
 * Show the control behind `key`. Resolves once the ring has started or there is nothing to wait
 * for; never rejects, so the caller can `await` it and then apply unconditionally.
 */
export async function revealSettingControl(
  key: string,
  options: { source: 'voice' | 'mcp' | 'palette'; quietly?: boolean },
  deps: SettingRevealDeps = liveSettingRevealDeps(),
): Promise<SettingRevealResult> {
  if (options.quietly === true) return 'quietly';
  const spec = deps.specFor(key);
  if (spec === undefined || spec.noControl === true || spec.page === null) return 'no-control';
  if (deps.onScreen(key)) return 'on-screen';
  // Navigating to Settings runs the editor's navigation guard, which raises Save/Discard for a dirty
  // file. A courtesy reveal never does that: skip it, and the change still applies.
  if (deps.unsavedFile()) return 'unsaved';

  const ref: ResourceRef = {
    kind: 'setting',
    page: spec.page,
    ...(spec.section === undefined ? {} : { section: spec.section }),
    key,
  };
  const timer: { id?: ReturnType<typeof setTimeout> } = {};
  const timedOut = new Promise<'timeout'>((resolve) => {
    timer.id = setTimeout(() => resolve('timeout'), SETTING_REVEAL_WAIT_MS);
  });
  try {
    const outcome = await Promise.race([
      deps.reveal(ref, options.source === 'mcp' ? 'mcp' : 'companion').catch(() => null),
      timedOut,
    ]);
    if (outcome === 'timeout') return 'timeout';
    if (outcome !== null && outcome.ok) {
      lastRevealed = { page: spec.page, section: spec.section ?? null, at: Date.now() };
      return 'revealed';
    }
    return 'failed';
  } finally {
    clearTimeout(timer.id);
  }
}

/**
 * Reveal the control for a change the setter would accept as given and that would actually change
 * something. A refusal (including a confirm-tier change not yet confirmed), or a change to the
 * value it already has, shows nothing: there is no flip to watch.
 */
export async function revealSettingChange<C extends RevealableChange = CompanionSettingChange>(
  change: C,
  source: Exclude<CompanionSettingSource, 'page'> | 'palette',
  quietly: boolean,
  preview: (change: C, source: CompanionSettingSource) => RevealPreview = previewCompanionSetting as unknown as (
    change: C,
    source: CompanionSettingSource,
  ) => RevealPreview,
  deps?: SettingRevealDeps,
): Promise<SettingRevealResult | 'unchanged' | 'refused'> {
  // Previewed exactly as it will be applied. A confirm-tier change that has not been confirmed is
  // refused here, so it is not shown before the user has been asked; once it carries `confirmed`
  // (after the yes) it is shown and applied.
  const checked = preview(change, source as CompanionSettingSource);
  if (!checked.ok) return 'refused';
  if (JSON.stringify(checked.previous) === JSON.stringify(checked.next)) return 'unchanged';
  return revealSettingControl(change.key, { source, quietly }, deps);
}
