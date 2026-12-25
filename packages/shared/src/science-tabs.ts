/**
 * The Science view's tabs in Studio: Science's own three and Simulator's three, which Studio mounts in the same
 * view. A `midnite-studio://view?id=science&tab=…` link lands on one. Import-free, so the launcher can take it by
 * source path.
 */
export const SCIENCE_TABS = ['notebooks', 'templates', 'reference', 'sim-automata', 'sim-worlds', 'sim-agents'] as const;
export type ScienceLinkTab = (typeof SCIENCE_TABS)[number];

export function isScienceTab(value: unknown): value is ScienceLinkTab {
  return typeof value === 'string' && (SCIENCE_TABS as readonly string[]).includes(value);
}
