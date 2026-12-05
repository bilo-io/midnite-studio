/** Menu panel width in px: Tailwind `w-72`. */
export const MENU_WIDTH_PX = 288;

export type MenuAlign = 'start' | 'end';

/**
 * Which edge of its trigger a dropdown panel hangs from. Start-aligned (the
 * panel's left edge on the trigger's) unless that pushes the panel past the
 * viewport's right edge and end-aligning fits better, so a trigger at the far
 * right of a toolbar opens inward instead of widening the page.
 */
export function resolveMenuAlign(
  trigger: { left: number; right: number },
  viewportWidth: number,
  menuWidth: number = MENU_WIDTH_PX,
): MenuAlign {
  if (trigger.left + menuWidth <= viewportWidth) return 'start';
  return trigger.right - menuWidth >= 0 ? 'end' : 'start';
}
