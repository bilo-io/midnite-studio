import { pathToFileURL } from 'node:url';

import { app, net, protocol } from 'electron';

import { readBlob } from '@midnite/studio-git-engine';
import {
  isMarkdownImagePath,
  CAPTURE_FILE_HOST,
  LIBRARY_FILE_HOST,
  MSTUDIO_GAME_SCHEME,
  isSafeBlobRev,
  MSTUDIO_BLOB_MAX_BYTES,
  MSTUDIO_FILE_SCHEME,
  MSTUDIO_TILE_SCHEME,
  MSTUDIO_IMAGE_ONLY_PARAM,
  MSTUDIO_IMAGE_ONLY_VALUE,
  NOTE_ASSET_HOST,
} from '@midnite/studio-shared';

import { confineToRoot, joinWithin, resolveScopeRoot, type FsScopeRequest } from './fs-scope';

/**
 * `mstudio-file://<scope>/<repoId|->/<relPath>` — how media bytes reach the
 * renderer. Images, video, audio and PDFs never cross IPC as payloads; the
 * protocol streams them from disk through `net.fetch`, which keeps range
 * requests (video seeking) and backpressure for free.
 *
 * Same jail as the fs channels: scope root + `confineToRoot`, so a crafted
 * URL cannot read outside a repo checkout or `~/.claude`.
 *
 * **Default session only.** `protocol.handle` on the module-level `protocol`
 * object registers against `session.defaultSession`, never against a named
 * partition — so a `WebContentsView` on Phase 32's `persist:browser`
 * partition (`packages/features/browser/main/browser-service.ts`) cannot resolve an `mstudio-file:` URL
 * at all, and the renderer's media path stays unreachable from a remote
 * page. Phase 32 Theme B depends on that staying true; `fs-protocol.test.ts`
 * asserts it.
 */

/**
 * Must run before `app.whenReady` — Chromium fixes the scheme list at startup.
 *
 * **One call, both schemes.** Electron keeps only the last
 * `registerSchemesAsPrivileged` list, so a second call from the games runner
 * would silently unregister `mstudio-file`. `mstudio-file`: `stream` lets
 * `<video>` seek, `supportFetchAPI` lets the renderer fetch it. `mstudio-game`
 * (Phase 107 Theme B) is `standard` so a game gets a real origin
 * (`mstudio-game://<gameId>`) for ES modules and `localStorage`, `secure` so it
 * counts as a secure context, and `corsEnabled` for module requests. Only a
 * run's own session ever handles it — see `game-protocol.ts`.
 */
export function registerPrivilegedSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: MSTUDIO_FILE_SCHEME, privileges: { stream: true, supportFetchAPI: true } },
    {
      scheme: MSTUDIO_GAME_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
    },
    // Phase 108 Theme B: map tiles, served by main/media/map/tile-protocol.ts.
    { scheme: MSTUDIO_TILE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  ]);
}

/**
 * Content types Chromium needs told about. Most media sniffs fine from bytes,
 * but the PDF viewer and SVG rendering both key off the header — a `file:`
 * fetch reports `application/octet-stream` and the iframe downloads instead
 * of displaying.
 */
const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  aac: 'audio/aac',
};

/**
 * The second lock (Phase 91 Theme E): refuse a request whose referrer is a foreign web origin.
 * The isolation otherwise rests only on `protocol.handle` binding to the default session. Only
 * a parseable `http(s)` referrer that is not the app's own dev origin is refused: the packaged
 * app's own pages report a `file:` referrer, `''` or `about:client` (all fine), and a missing
 * referrer cannot be told from a stripped one, so it is not grounds to break local images.
 */
export function isForeignReferrer(referrer: string | undefined): boolean {
  if (!referrer || referrer === 'about:client') return false;
  let parsed: URL;
  try {
    parsed = new URL(referrer);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  const dev = process.env['MSTUDIO_RENDERER_URL'] ?? 'http://localhost:5173';
  return app.isPackaged || parsed.origin !== new URL(dev).origin;
}

/** After `whenReady`, before the window loads anything that renders media. */
export function installMgitFileProtocol(): void {
  protocol.handle(MSTUDIO_FILE_SCHEME, async (request) => {
    // A `?rev=` request asks for the file as it was at a revision, which is an
    // object-database read rather than a disk read — see `resolveBlobRequest`.
    const blob = await resolveBlobRequest(request.url);
    if (blob.kind === 'invalid') return new Response('not found', { status: 404 });
    if (blob.kind === 'blob') {
      const read = await readBlob(blob.repoPath, blob.rev, blob.relPath, {
        maxBytes: MSTUDIO_BLOB_MAX_BYTES,
      });
      if (!read.ok) {
        return new Response(read.reason, { status: read.reason === 'too-large' ? 413 : 404 });
      }
      const headers = new Headers({ 'content-length': String(read.bytes.length) });
      const blobMime = MIME_BY_EXT[extensionOf(blob.relPath)];
      if (blobMime) headers.set('content-type', blobMime);
      // A blob at a rev is immutable, so the renderer may cache it forever —
      // which is what makes flipping between before/after in the image viewer
      // instant instead of a refetch per toggle.
      headers.set('cache-control', 'public, max-age=31536000, immutable');
      return new Response(new Uint8Array(read.bytes), { status: 200, headers });
    }

    const target = await resolveRequestPath(request.url, request.referrer);
    if (!target) return new Response('not found', { status: 404 });

    const response = await net.fetch(pathToFileURL(target).toString(), {
      headers: request.headers,
      bypassCustomProtocolHandlers: true,
    });

    const mime = MIME_BY_EXT[extensionOf(target)];
    if (!mime) return response;
    const headers = new Headers(response.headers);
    headers.set('content-type', mime);
    /*
      Images revalidate; other media is left exactly as it was.

      A working-tree image is the "after" side of an image diff, and its URL
      does not change when the bytes on disk do — so a cached response would
      show yesterday's screenshot next to today's "before" and look like the
      diff was wrong. The narrow scope is deliberate: video and audio go
      through Chromium's range machinery, which is worth not disturbing for a
      staleness problem a file nobody re-exports mid-session does not have.
    */
    if (mime.startsWith('image/')) headers.set('cache-control', 'no-cache');
    // An SVG is a document that can carry script. As an `<img>` Chromium never
    // runs it; this header keeps that true if the URL is ever opened directly.
    if (mime === 'image/svg+xml') {
      headers.set('content-security-policy', SVG_DOCUMENT_CSP);
      headers.set('x-content-type-options', 'nosniff');
    }
    return new Response(response.body, { status: response.status, headers });
  });
}

/**
 * Phase 99 Theme D — the `video` host (`mstudio-file://video/-/<relPath>`)
 * resolves against the Video tab's resolved root, injected from
 * `main/index.ts` so this module stays free of the video service. Unset, the
 * host 404s like any other unknown scope.
 */
let videoRootProvider: () => Promise<string | null> = async () => null;

export function setVideoFileRootProvider(provider: () => Promise<string | null>): void {
  videoRootProvider = provider;
}

/**
 * Phase 113 Theme R — the `library` host (`mstudio-file://library/<rootId>/<relPath>`) is Media ▸
 * Library's: the feature resolves it through its index and the root's path jail
 * (`libraryFileResolver`), injected from `ipc/media-library-handlers.ts`. Unset, the host 404s.
 */
let libraryResolver: (rawUrl: string) => Promise<string | null> = async () => null;

export function setLibraryFileResolver(resolver: (rawUrl: string) => Promise<string | null>): void {
  libraryResolver = resolver;
}

/**
 * Phase 113 Theme K — the `capture` host (`mstudio-file://capture/<captures|clipboard>/<file>`) is
 * Capture's: the feature answers only a name it generated itself, inside its own data directory
 * (`captureFileResolver`), injected from `ipc/capture-handlers.ts`. Unset, the host 404s.
 */
let captureResolver: (rawUrl: string) => Promise<string | null> = async () => null;

export function setCaptureFileResolver(resolver: (rawUrl: string) => Promise<string | null>): void {
  captureResolver = resolver;
}

/**
 * Notes unit C — the `notes` host (`mstudio-file://notes/<noteId>/<hash>.<ext>`) is the notes
 * feature's: it answers only the exact asset URL shape `parseNoteAssetUrl` accepts, inside its own
 * `userData/notes/assets/` directory (`createNoteAssetStore().resolveUrl`), injected from
 * `ipc/notes-handlers.ts`. Unset, the host 404s.
 */
let noteAssetResolver: (rawUrl: string) => Promise<string | null> = async () => null;

export function setNoteAssetResolver(resolver: (rawUrl: string) => Promise<string | null>): void {
  noteAssetResolver = resolver;
}

/** Script-free policy for an SVG served off disk. Exported for the tests. */
export const SVG_DOCUMENT_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

/**
 * Parse + confine. Exported for the jail tests. Fails CLOSED on anything malformed.
 *
 * A request carrying `?as=image` (a markdown preview's `<img>`, see
 * `mstudioImageUrl`) is narrowed further: both the requested name and the real
 * path it resolved to must be an image extension, so neither `![x](.env)` nor
 * an in-repo `logo.png → ../.env` symlink serves anything but an image.
 */
export async function resolveRequestPath(
  rawUrl: string,
  referrer?: string,
): Promise<string | null> {
  if (isForeignReferrer(referrer)) return null;
  const target = await resolveConfinedPath(rawUrl);
  if (target === null) return null;
  let imageOnly: boolean;
  let requested: string;
  try {
    const url = new URL(rawUrl);
    imageOnly = url.searchParams.get(MSTUDIO_IMAGE_ONLY_PARAM) === MSTUDIO_IMAGE_ONLY_VALUE;
    requested = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (imageOnly && !(isMarkdownImagePath(requested) && isMarkdownImagePath(target))) return null;
  return target;
}

async function resolveConfinedPath(rawUrl: string): Promise<string | null> {
  // One try around the whole parse: `new URL` throws on garbage and
  // `decodeURIComponent` throws on invalid percent-encoding (`%zz`), and a
  // crafted URL must land on the same null as every other jail failure.
  let scopeReq: FsScopeRequest;
  let relPath: string;
  try {
    const url = new URL(rawUrl);
    // URL lowercases the hostname; both scope names are already lowercase.
    const scope = url.hostname;
    const segments = url.pathname.split('/').filter((s) => s.length > 0);
    const repoId = segments.shift();
    if (!repoId) return null;
    relPath = segments.map((s) => decodeURIComponent(s)).join('/');

    if (scope === 'repo') {
      const worktreePath = url.searchParams.get('wt');
      scopeReq = {
        scope: 'repo',
        repoId: decodeURIComponent(repoId),
        ...(worktreePath ? { worktreePath } : {}),
      };
    } else if (scope === 'claude-home') {
      scopeReq = { scope: 'claude-home' };
    } else if (scope === 'video') {
      const videoRoot = await videoRootProvider();
      return videoRoot ? confineToRoot(videoRoot, relPath) : null;
    } else if (scope === LIBRARY_FILE_HOST) {
      return await libraryResolver(rawUrl);
    } else if (scope === CAPTURE_FILE_HOST) {
      return await captureResolver(rawUrl);
    } else if (scope === NOTE_ASSET_HOST) {
      return await noteAssetResolver(rawUrl);
    } else {
      return null;
    }
  } catch {
    return null;
  }

  const root = await resolveScopeRoot(scopeReq);
  if (!root) return null;
  return confineToRoot(root, relPath);
}

const extensionOf = (path: string): string => path.slice(path.lastIndexOf('.') + 1).toLowerCase();

/**
 * The `?rev=` half of the scheme: a request for a path's bytes AT A REVISION.
 *
 * Answers `none` for a plain media request so the caller falls through to the
 * disk path, and `invalid` — never `none` — for a malformed `rev` request, so a
 * crafted rev 404s instead of quietly serving the worktree file at that path.
 *
 * The jail differs in kind here: nothing is read off disk, so a symlink cannot
 * point out of the repo and `..` cannot escape it — git resolves the path
 * inside the tree it was given. What still has to hold is that the *repo* is
 * one the registry knows (`resolveScopeRoot`), that the path normalises to
 * somewhere inside it (`joinWithin`, so a `../../etc/passwd` request is refused
 * rather than quietly reaching a git-tracked file above the root), and that the
 * rev cannot be mistaken for a flag (`isSafeBlobRev`).
 *
 * Exported for the jail tests.
 */
export type BlobRequest =
  /** No `rev` — an ordinary media request, to be served off disk. */
  | { kind: 'none' }
  /** A `rev` request that failed parsing or confinement. Must 404, not fall through. */
  | { kind: 'invalid' }
  | { kind: 'blob'; repoPath: string; rev: string; relPath: string };

export async function resolveBlobRequest(rawUrl: string): Promise<BlobRequest> {
  let repoId: string;
  let relPath: string;
  let rev: string;
  let worktreePath: string | null;
  try {
    const url = new URL(rawUrl);
    const raw = url.searchParams.get('rev');
    if (raw === null) return { kind: 'none' };
    if (url.hostname !== 'repo') return { kind: 'invalid' };
    rev = raw;
    if (!isSafeBlobRev(rev)) return { kind: 'invalid' };

    const segments = url.pathname.split('/').filter((s) => s.length > 0);
    const id = segments.shift();
    if (!id) return { kind: 'invalid' };
    repoId = decodeURIComponent(id);
    relPath = segments.map((s) => decodeURIComponent(s)).join('/');
    if (relPath.length === 0) return { kind: 'invalid' };
    worktreePath = url.searchParams.get('wt');
  } catch {
    return { kind: 'invalid' };
  }

  const root = await resolveScopeRoot({
    scope: 'repo',
    repoId,
    ...(worktreePath ? { worktreePath } : {}),
  });
  if (root === null) return { kind: 'invalid' };
  if (joinWithin(root, relPath) === null) return { kind: 'invalid' };

  return { kind: 'blob', repoPath: root, rev, relPath };
}
