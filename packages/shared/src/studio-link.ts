/**
 * `midnite-studio://view?id=<ViewId>[&tab=<MediaTab>|&page=<SettingsPageId>]` — the link that opens
 * Midnite Studio on one of its views, spelled once for both ends of it.
 *
 * The Midnite Apps launcher (`apps/launcher`) builds these for its tiles: until
 * each app ships on its own, every tile resolves to Studio and lands on the
 * view that app will one day be (Coder → Sessions, Cleaner → Optimizer). The
 * desktop's `parseDeepLink` reads them back. One builder for both is what keeps
 * a tile from pointing at a view the parser no longer accepts.
 *
 * Type-only imports and nothing else: the launcher takes this file by a source
 * alias (`@midnite/studio-shared/studio-link`) rather than through the package
 * barrel — the same reason `install-command.ts` is import-free — so its
 * renderer never bundles the wire contract's zod schemas.
 */

import type { SettingsPageId, ViewId } from './domain/view';
import { gameDevTargetForMediaTab, type GameEngineTab, type MediaTab } from './media';
import type { GitLinkView } from './midnite-link';
import type { ScienceLinkTab } from './science-tabs';
import type { StartupTab } from './startup-tabs';
import type { VanguardTab } from './vanguard';

export const STUDIO_PROTOCOL = 'midnite-studio:' as const;

/** Every tab a `view` link can carry: Media's, Guardian's, Startup's, Science's, and the Game Engine's (the Assets tabs are media tabs). */
export type StudioViewTab = MediaTab | VanguardTab | StartupTab | ScienceLinkTab | GameEngineTab;

/**
 * Builds the link; `tab` only means something next to `view: 'media'`, `'assets'`, `'game-engine'`, `'vanguard'`,
 * `'startup'` or `'science'`, and is dropped elsewhere. A Media tab that moved to the GameDev group (`media` + `sprite`)
 * is spelled as its new home, so an old caller still lands in the right place.
 */
export function studioViewLink(view: ViewId, tab?: StudioViewTab): string {
  const moved = view === 'media' ? gameDevTargetForMediaTab(tab) : null;
  if (moved) return studioViewLink(moved.view, moved.tab);
  const params = new URLSearchParams({ id: view });
  if (tab !== undefined && (view === 'media' || view === 'assets' || view === 'game-engine' || view === 'vanguard' || view === 'startup' || view === 'science')) params.set('tab', tab);
  return `${STUDIO_PROTOCOL}//view?${params.toString()}`;
}

/** Opens Science on a tab, or on one notebook: `midnite-studio://view?id=science&tab=notebooks&notebook=<id>`. */
export function studioScienceLink(tab: ScienceLinkTab, notebook?: string): string {
  const params = new URLSearchParams({ id: 'science', tab });
  if (notebook !== undefined && tab === 'notebooks') params.set('notebook', notebook);
  return `${STUDIO_PROTOCOL}//view?${params.toString()}`;
}

/** Opens Settings on one page: `midnite-studio://view?id=settings&page=<page>`. */
export function studioSettingsLink(page: SettingsPageId): string {
  const params = new URLSearchParams({ id: 'settings', page });
  return `${STUDIO_PROTOCOL}//view?${params.toString()}`;
}

/**
 * Midnite Git's views in Studio (Phase 119 Theme F): `midnite-studio://git?view=<git-host|git-mirrors|git-runners>`.
 * Its own action rather than a `view?id=` link because the three are tabs of one rail row, not
 * `ViewId`s; the desktop's `parseDeepLink` reads it back as `{ kind: 'git', view }`.
 */
export function studioGitLink(view: GitLinkView): string {
  return `${STUDIO_PROTOCOL}//git?${new URLSearchParams({ view }).toString()}`;
}

/**
 * Opens `url` in Studio's browser panel — a `reveal` link carrying a
 * `browserTab` ref, byte-for-byte what `resourceRefLink` builds for one. Spelled
 * here without it because `resource-ref.ts` imports zod and this file may not;
 * `studio-link.test.ts` holds the two to the same output.
 */
export function studioBrowserLink(url: string): string {
  return studioRevealLinkFromParam(encodeRefParam({ kind: 'browserTab', url }));
}

/**
 * base64url of a ref's JSON — the `ref=` parameter of `midnite-studio://reveal` and of
 * `midnite://open`. The same bytes `resourceRefLink` produces; kept here zod-free so the
 * launcher can take it by source path.
 */
export function encodeRefParam(ref: object): string {
  const bytes = new TextEncoder().encode(JSON.stringify(ref));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * `midnite-studio://run?req=<param>` from an already-encoded agent run (`encodeAgentRunParam`) —
 * Phase 113 Theme O's hand-off. Studio decodes and validates it on arrival, resolves the repository
 * among the ones already open, and always asks before anything runs.
 */
export function studioRunLinkFromParam(param: string): string {
  return `${STUDIO_PROTOCOL}//run?req=${param}`;
}

/** `midnite-studio://reveal?ref=<param>` from an already-encoded ref (Studio validates it on arrival). */
export function studioRevealLinkFromParam(param: string): string {
  return `${STUDIO_PROTOCOL}//reveal?ref=${param}`;
}

/**
 * `midnite-studio://capture?id=<CaptureId>` — Midnite Capture's "Open in Midnite Studio" (Phase 113
 * Theme K): Studio asks, then imports that capture from Midnite Capture's own captures directory and shows
 * it in its Capture view, where Send to reaches a chat, a PR comment or a Creator project. Only the id
 * travels — never a path; Studio's parser validates it against the capture id pattern.
 */
export function studioCaptureLink(id: string): string {
  return `${STUDIO_PROTOCOL}//capture?${new URLSearchParams({ id }).toString()}`;
}

/**
 * `midnite-studio://account?handoff=<code>` — the launcher signing Studio in (Phase 156 Theme D). The
 * code is single-use and lives 60 s; Studio's main process redeems it at
 * `/api/v1/auth/desktop/handoff/redeem` and keeps its own session. A failed or expired code is
 * ignored, never surfaced.
 */
export function studioAccountLink(code: string): string {
  return `${STUDIO_PROTOCOL}//account?${new URLSearchParams({ handoff: code }).toString()}`;
}
