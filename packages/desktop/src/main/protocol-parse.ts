import {
  CaptureIdSchema,
  ASSET_TABS,
  decodeAgentRunParam,
  GAME_ENGINE_TABS,
  gameDevTargetForMediaTab,
  GIT_LINK_VIEWS,
  isScienceTab,
  isStartupTab,
  ScienceNotebookIdSchema,
  type GameEngineTab,
  type GitLinkView,
  decodeResourceRefParam,
  type AgentRunHandoff,
  MEDIA_TABS,
  SETTINGS_PAGE_IDS,
  VANGUARD_TABS,
  VIEW_IDS,
  type MediaTab,
  type ResourceRef,
  type SettingsPageId,
  type ScienceLinkTab,
  type StartupTab,
  type VanguardTab,
  type ViewId,
} from '@midnite/studio-shared';

export type DeepLink =
  | { kind: 'open'; repo: string }
  | { kind: 'clone'; url: string }
  | { kind: 'reveal'; ref: ResourceRef | null }
  | { kind: 'run'; run: AgentRunHandoff | null }
  | { kind: 'view'; view: ViewId; tab?: MediaTab | GameEngineTab | VanguardTab | StartupTab | ScienceLinkTab; page?: SettingsPageId; notebook?: string }
  | { kind: 'capture'; id: string | null }
  /** Midnite Git's views (Phase 119 Theme F); an unknown view is `null`, which lands on the front door. */
  | { kind: 'git'; view: GitLinkView | null }
  /** The launcher's account handoff (Phase 156 Theme D); a malformed code is `null`, which main ignores. */
  | { kind: 'account'; handoff: string | null };

/**
 * Pure deep-link URL parser (Phase 33 Theme C).
 *
 * Grammars:
 * - midnite-studio://open?repo=<encoded-abs-path>
 * - midnite-studio://clone?url=<encoded-repo-url>
 * - midnite-studio://reveal?ref=<base64url JSON ResourceRef> (Phase 112 Theme I) —
 *   a payload that fails validation yields `ref: null`, which the renderer toasts.
 * - midnite-studio://run?req=<base64url JSON { issueUrl, skill }> (Phase 113 Theme O) — an agent-run
 *   hand-off from an app with no terminal. A payload that fails `AgentRunHandoffSchema` yields
 *   `run: null`, which the renderer refuses with a toast; a valid one is still only a proposal — the
 *   renderer resolves the repository among the open ones and always confirms.
 * - midnite-studio://view?id=<ViewId>[&tab=<MediaTab>|&page=<SettingsPageId>] — the Midnite Apps launcher's
 *   tiles (`studioViewLink`). An unknown view is `null`; an unknown or misplaced
 *   `tab` (or `page`, valid only on `settings`) is dropped rather than failing the whole link.
 * - midnite-studio://git?view=<git-host|git-mirrors|git-runners> (Phase 119 Theme F) — `studioGitLink`, Midnite Git's
 *   dashboard, mirrors and runners. An unknown `view` is `null`: the link still lands on Midnite Git.
 * - midnite-studio://capture?id=<CaptureId> (Phase 113 Theme K) — Midnite Capture's "Open in Midnite
 *   Studio" (`studioCaptureLink`). Only the id travels; one that fails `CaptureIdSchema` yields
 *   `id: null`, which the renderer refuses with a toast. A valid one is still only a proposal — the
 *   renderer confirms before main copies that capture out of Midnite Capture's own directory.
 *
 * - midnite-studio://account?handoff=<code> (Phase 156 Theme D) — `studioAccountLink`, the launcher signing
 *   Studio in. Main redeems the code itself; the renderer never sees it. A code that is not 43 base64url
 *   characters yields `handoff: null`.
 *
 * Returns `null` on any malformed input, invalid scheme/host, non-absolute repo path,
 * path with NUL bytes, or clone URL scheme other than https/ssh/git.
 */
export function parseDeepLink(raw: string): DeepLink | null {
  if (!raw || typeof raw !== 'string') return null;

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'midnite-studio:') return null;

    const action = parsed.hostname || parsed.pathname.replace(/^\/\//, '').split('/')[0];

    if (action === 'open') {
      const repo = parsed.searchParams.get('repo');
      if (!repo || !repo.startsWith('/') || repo.includes('\0')) return null;
      return { kind: 'open', repo };
    }

    if (action === 'clone') {
      const url = parsed.searchParams.get('url');
      if (!url) return null;
      try {
        const parsedUrl = new URL(url);
        if (!['https:', 'ssh:', 'git:'].includes(parsedUrl.protocol)) return null;
      } catch {
        if (!url.startsWith('git@') && !url.includes(':')) return null;
      }
      return { kind: 'clone', url };
    }

    if (action === 'reveal') {
      const param = parsed.searchParams.get('ref');
      return { kind: 'reveal', ref: param ? decodeResourceRefParam(param) : null };
    }

    if (action === 'run') {
      return { kind: 'run', run: decodeAgentRunParam(parsed.searchParams.get('req')) };
    }

    if (action === 'view') {
      const id = parsed.searchParams.get('id');
      if (!id || !(VIEW_IDS as readonly string[]).includes(id)) return null;
      const view = id as ViewId;
      const tab = parsed.searchParams.get('tab');
      // Sprites, Models, Animations, Terrain, Maps and Games left Media for the GameDev rail group: an old
      // `view=media&tab=sprite` link lands on the Assets or Game Engine view instead.
      const moved = view === 'media' ? gameDevTargetForMediaTab(tab) : null;
      if (moved) return { kind: 'view', view: moved.view, tab: moved.tab };
      if (view === 'media' && tab !== null && (MEDIA_TABS as readonly string[]).includes(tab)) {
        return { kind: 'view', view, tab: tab as MediaTab };
      }
      if (view === 'assets' && tab !== null && (ASSET_TABS as readonly string[]).includes(tab)) {
        return { kind: 'view', view, tab: tab as MediaTab };
      }
      if (view === 'game-engine' && tab !== null && (GAME_ENGINE_TABS as readonly string[]).includes(tab)) {
        return { kind: 'view', view, tab: tab as GameEngineTab };
      }
      if (view === 'vanguard' && tab !== null && (VANGUARD_TABS as readonly string[]).includes(tab)) {
        return { kind: 'view', view, tab: tab as VanguardTab };
      }
      if (view === 'startup' && isStartupTab(tab)) return { kind: 'view', view, tab };
      if (view === 'science') {
        // A notebook link opens the notebooks tab whatever `tab` says; a malformed id is dropped.
        const notebook = ScienceNotebookIdSchema.safeParse(parsed.searchParams.get('notebook'));
        if (notebook.success) return { kind: 'view', view, tab: 'notebooks', notebook: notebook.data };
        if (isScienceTab(tab)) return { kind: 'view', view, tab };
      }
      const page = parsed.searchParams.get('page');
      if (view === 'settings' && page !== null && (SETTINGS_PAGE_IDS as readonly string[]).includes(page)) {
        return { kind: 'view', view, page: page as SettingsPageId };
      }
      return { kind: 'view', view };
    }

    if (action === 'git') {
      const view = parsed.searchParams.get('view');
      return { kind: 'git', view: (GIT_LINK_VIEWS as readonly string[]).includes(view ?? '') ? (view as GitLinkView) : null };
    }

    if (action === 'capture') {
      const id = CaptureIdSchema.safeParse(parsed.searchParams.get('id'));
      return { kind: 'capture', id: id.success ? id.data : null };
    }

    if (action === 'account') {
      const code = parsed.searchParams.get('handoff');
      return { kind: 'account', handoff: code !== null && HANDOFF_CODE.test(code) ? code : null };
    }

    return null;
  } catch {
    return null;
  }
}

/** A handoff code's shape: 32 random bytes, base64url (the server's `OPAQUE_ID`). */
const HANDOFF_CODE = /^[A-Za-z0-9_-]{43}$/;
