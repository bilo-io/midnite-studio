import { MSTUDIO_FILE_SCHEME } from './fs';

/**
 * Note assets (Notes unit C): images and videos pasted, dropped or picked into a
 * note. The renderer hands main the bytes (`notes.saveAsset`); main sniffs what
 * they are, names the file by its content hash and stores it under the notes data
 * directory (`<notes dir>/notes/assets/<noteId>/<hash>.<ext>`). The note body then
 * refers to it with a URL on the existing jailed `mstudio-file:` scheme, under its
 * own `notes` host:
 *
 *     ![alt](mstudio-file://notes/<noteId>/<hash>.png)
 *     ![video](mstudio-file://notes/<noteId>/<hash>.mp4)
 *
 * A video is written with image syntax too: it is the one form every markdown
 * tool round-trips untouched (an HTML `<video>` line is raw HTML that the preview
 * escapes and many tools strip), and the extension says it is a video.
 *
 * The URL shape is fixed and checked by {@link parseNoteAssetUrl} on both sides:
 * a safe note id and a 32-hex-digit hash name with an allowed extension. Nothing
 * else under the `notes` host resolves, so no `..`, separator or other name can
 * reach the disk.
 */

/** The `mstudio-file:` host note assets are served under. */
export const NOTE_ASSET_HOST = 'notes';

/** Image types a note may embed. SVG is deliberately absent: it is a document that can carry script. */
export const NOTE_IMAGE_EXTENSIONS = ['png', 'jpg', 'gif', 'webp'] as const;
/** Video types a note may embed. */
export const NOTE_VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov'] as const;

export type NoteImageExtension = (typeof NOTE_IMAGE_EXTENSIONS)[number];
export type NoteVideoExtension = (typeof NOTE_VIDEO_EXTENSIONS)[number];
export type NoteAssetExtension = NoteImageExtension | NoteVideoExtension;
export type NoteAssetMedia = 'image' | 'video';

/** Size caps. The bytes cross IPC once, as a structured-cloned `Uint8Array`. */
export const NOTE_IMAGE_MAX_BYTES = 20 * 1024 * 1024;
export const NOTE_VIDEO_MAX_BYTES = 100 * 1024 * 1024;

/** What the file picker and the drop target accept (main re-checks the bytes regardless). */
export const NOTE_IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp';
export const NOTE_VIDEO_ACCEPT = 'video/mp4,video/webm,video/quicktime';

/** A note id that is safe as one path segment. Notes get `crypto.randomUUID()` ids. */
export const NOTE_ASSET_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

const VIDEO_EXT_SET: ReadonlySet<string> = new Set(NOTE_VIDEO_EXTENSIONS);
const ASSET_NAME_RE = /^([0-9a-f]{32})\.(png|jpg|gif|webp|mp4|webm|mov)$/;

export function noteAssetMedia(ext: NoteAssetExtension): NoteAssetMedia {
  return VIDEO_EXT_SET.has(ext) ? 'video' : 'image';
}

/** `mstudio-file://notes/<noteId>/<fileName>`. Callers pass only values main produced. */
export function noteAssetUrl(noteId: string, fileName: string): string {
  return `${MSTUDIO_FILE_SCHEME}://${NOTE_ASSET_HOST}/${noteId}/${fileName}`;
}

export type ParsedNoteAssetUrl = {
  noteId: string;
  fileName: string;
  ext: NoteAssetExtension;
  media: NoteAssetMedia;
};

/**
 * Parse a note asset URL, or null for anything that is not exactly one. Strict on
 * purpose — no percent-encoding, no query, no extra segment — so the renderer and
 * main's protocol handler agree on one shape and a crafted URL cannot widen it.
 */
export function parseNoteAssetUrl(raw: string | undefined | null): ParsedNoteAssetUrl | null {
  if (!raw) return null;
  const prefix = `${MSTUDIO_FILE_SCHEME}://${NOTE_ASSET_HOST}/`;
  if (!raw.startsWith(prefix)) return null;
  const segments = raw.slice(prefix.length).split('/');
  if (segments.length !== 2) return null;
  const [noteId, fileName] = segments as [string, string];
  if (!NOTE_ASSET_ID_RE.test(noteId)) return null;
  const m = ASSET_NAME_RE.exec(fileName);
  if (!m) return null;
  const ext = m[2] as NoteAssetExtension;
  return { noteId, fileName, ext, media: noteAssetMedia(ext) };
}

/**
 * Whether a markdown image `src` names a video, by its extension (query and
 * fragment ignored). This is how `![video](x.mp4)` reads back as a video block and
 * renders as a `<video>` in the preview.
 */
export function isVideoSrc(src: string | undefined | null): boolean {
  if (!src) return false;
  const path = (src.split('#')[0] ?? '').split('?')[0] ?? '';
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 && VIDEO_EXT_SET.has(name.slice(dot + 1).toLowerCase());
}

const MP4_BRANDS: ReadonlySet<string> = new Set([
  'isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V ', 'M4VP', 'dash', 'mmp4', 'MSNV', 'f4v ',
]);

/**
 * What the bytes actually are, from their magic numbers — never from a name or a
 * declared mime, which the renderer controls. Null for anything not allowed.
 */
export function sniffNoteAsset(bytes: Uint8Array): NoteAssetExtension | null {
  const at = (offset: number, ...sig: number[]) => sig.every((b, k) => bytes[offset + k] === b);
  const ascii = (offset: number, text: string) => at(offset, ...Array.from(text, (c) => c.charCodeAt(0)));
  if (bytes.length < 12) return null;
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'jpg';
  if (ascii(0, 'GIF87a') || ascii(0, 'GIF89a')) return 'gif';
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'webp';
  if (at(0, 0x1a, 0x45, 0xdf, 0xa3)) return 'webm';
  if (ascii(4, 'ftyp')) {
    // ISO-BMFF also carries HEIC/AVIF stills: only known video brands count.
    const brand = String.fromCharCode(...bytes.subarray(8, 12));
    if (brand === 'qt  ') return 'mov';
    if (MP4_BRANDS.has(brand)) return 'mp4';
  }
  return null;
}
