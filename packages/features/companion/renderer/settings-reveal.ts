import {
  SETTING_SPECS,
  type CompanionSettingSource,
  type ResourceRef,
  type SettingSpec,
} from '@midnite/studio-shared';

import { previewCompanionSetting, type CompanionSettingChange } from './settings-apply';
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
  /** The ring had not started within {@link SETTING_REVEAL_WAIT_MS}. */
  | 'timeout';

/** The seams `revealSettingControl` reads and drives — live by default, faked in `settings-reveal.test.ts`. */
export type SettingRevealDeps = {
  specFor: (key: string) => SettingSpec | undefined;
  reveal: (ref: ResourceRef, caller: 'companion' | 'mcp') => Promise<RevealOutcome>;
  /** True when the control is mounted, visible and inside the viewport. */
  onScreen: (key: string) => boolean;
};

const SPEC_BY_KEY: ReadonlyMap<string, SettingSpec> = new Map(SETTING_SPECS.map((spec) => [spec.key, spec]));

/** True when the stamped control is mounted, laid out, not inert and inside the viewport. */
function controlOnScreen(key: string): boolean {
  for (const el of document.querySelectorAll<HTMLElement>('[data-setting-key]')) {
    if (el.getAttribute('data-setting-key') !== key) continue;
    if (el.closest('[inert]') !== null) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
  }
  return false;
}

export function liveSettingRevealDeps(): SettingRevealDeps {
  return {
    specFor: (key) => SPEC_BY_KEY.get(key),
    reveal: (ref, caller) => revealResource(ref, { caller }),
    onScreen: controlOnScreen,
  };
}

/**
 * Show the control behind `key`. Resolves once the ring has started or there is nothing to wait
 * for; never rejects, so the caller can `await` it and then apply unconditionally.
 */
export async function revealSettingControl(
  key: string,
  options: { source: 'voice' | 'mcp'; quietly?: boolean },
  deps: SettingRevealDeps = liveSettingRevealDeps(),
): Promise<SettingRevealResult> {
  if (options.quietly === true) return 'quietly';
  const spec = deps.specFor(key);
  if (spec === undefined || spec.noControl === true || spec.page === null) return 'no-control';
  if (deps.onScreen(key)) return 'on-screen';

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
    return outcome !== null && outcome.ok ? 'revealed' : 'failed';
  } finally {
    clearTimeout(timer.id);
  }
}

/**
 * Reveal the control for a change the setter would accept and that would actually change
 * something. A refusal, or a change to the value it already has, shows nothing: there is no
 * flip to watch.
 */
export async function revealSettingChange(
  change: CompanionSettingChange,
  source: Exclude<CompanionSettingSource, 'page'>,
  quietly: boolean,
  preview: (change: CompanionSettingChange, source: CompanionSettingSource) => ReturnType<typeof previewCompanionSetting> = previewCompanionSetting,
  deps?: SettingRevealDeps,
): Promise<SettingRevealResult | 'unchanged' | 'refused'> {
  // Previewed as confirmed, like the handoff's own pre-check: a confirm-tier change reaches here
  // only after its yes, and a refusal for want of one is not a reason to skip showing it.
  const checked = preview({ ...change, confirmed: true }, source);
  if (!checked.ok) return 'refused';
  if (JSON.stringify(checked.previous) === JSON.stringify(checked.next)) return 'unchanged';
  return revealSettingControl(change.key, { source, quietly }, deps);
}
