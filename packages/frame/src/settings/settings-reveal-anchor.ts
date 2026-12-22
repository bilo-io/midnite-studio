import type { SettingsSearchEntry } from './settings-search';

/**
 * Scroll a settings page to a search hit and flash it — the DOM half of settings search. The same
 * anchors and ring classes the companion's reveal uses (`data-settings-section`, `data-setting-key`,
 * `settings-section-highlight`, `setting-control-highlight`), so a searched control lights up exactly
 * as a spoken one does. Lives in the frame because the frame's `SettingsView` owns the search; the
 * companion's revealer (`app/compose/companion/revealers/tools.ts`) stays the app's.
 */

/** How long the ring stays on — matches `settings-section-flash` in the app's `styles.css`. */
export const SETTINGS_REVEAL_RING_MS = 1800;

const POLL_MS = 50;
/** The page may be a lazy chunk and an accordion animates open: poll, with timers (a hidden window fires no frames). */
const POLL_ATTEMPTS = 40;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function poll<T>(find: () => T | null): Promise<T | null> {
  for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt += 1) {
    const found = find();
    if (found) return found;
    await wait(POLL_MS);
  }
  return null;
}

/** Each ringing element's pending removal, so a second ring within the window restarts it rather than being cut short. */
const ringTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

function ring(element: HTMLElement, className: string): void {
  clearTimeout(ringTimers.get(element));
  element.classList.add(className);
  ringTimers.set(
    element,
    setTimeout(() => element.classList.remove(className), SETTINGS_REVEAL_RING_MS),
  );
}

const byAttr = (root: ParentNode, attr: string, value: string): HTMLElement | null => {
  for (const el of root.querySelectorAll<HTMLElement>(`[${attr}]`)) {
    if (el.getAttribute(attr) === value) return el;
  }
  return null;
};

/**
 * Open the hit's section if it is folded, then scroll to its control (or the section) and ring it.
 * Resolves `true` when something was rung. Never rejects.
 */
export async function revealSettingsAnchor(
  anchor: SettingsSearchEntry['anchor'],
  root: ParentNode = document,
): Promise<boolean> {
  if (!anchor || (anchor.section === undefined && anchor.key === undefined)) return false;
  const section =
    anchor.section === undefined
      ? null
      : await poll(() => byAttr(root, 'data-settings-section', anchor.section as string));
  section?.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')?.click();
  if (anchor.key !== undefined) {
    const control = await poll(() => byAttr(root, 'data-setting-key', anchor.key as string));
    if (control) {
      control.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      ring(control, 'setting-control-highlight');
      return true;
    }
  }
  if (section) {
    section.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    ring(section, 'settings-section-highlight');
    return true;
  }
  return false;
}
