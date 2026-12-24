import { createHash } from 'node:crypto';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  NOTE_ASSET_ID_RE,
  NOTE_IMAGE_MAX_BYTES,
  NOTE_VIDEO_MAX_BYTES,
  noteAssetMedia,
  noteAssetUrl,
  parseNoteAssetUrl,
  sniffNoteAsset,
  type NoteAssetMedia,
} from '@midnite/studio-shared';

/**
 * Note assets on disk (Notes unit C): `<directory>/notes/assets/<noteId>/<hash>.<ext>`,
 * beside the notes' own `<directory>/notes/<repoId>.json` — the same root
 * `createNotesStore` takes, so Studio keeps them under `userData` and Mind under
 * its own data directory. Never inside a repository.
 *
 * - The type comes from the bytes (`sniffNoteAsset`), never from the renderer's
 *   name or mime; SVG and anything else unrecognised is refused.
 * - The name is the content hash (sha-256, first 32 hex digits), so pasting the
 *   same screenshot twice stores it once, and a name can never carry a path.
 * - The note id must be one safe path segment; `resolveUrl` answers only the exact
 *   URL shape `parseNoteAssetUrl` accepts, so the protocol cannot be walked out of
 *   the assets directory.
 * - Cleanup: a note's directory goes when the note is deleted (`removeNote`). An
 *   asset whose markdown was edited out of a note is kept until then — the user may
 *   undo the edit or paste the line back, and the hash name makes keeping it free.
 */

export type SaveAssetResult =
  | { ok: true; ref: string; media: NoteAssetMedia }
  | { ok: false; kind: 'unsupported' | 'too-large' | 'invalid' | 'error'; message: string };

export type NoteAssetStore = {
  save: (noteId: string, bytes: Uint8Array) => Promise<SaveAssetResult>;
  /** Delete every asset of a note. Never throws. */
  removeNote: (noteId: string) => Promise<void>;
  /** `mstudio-file://notes/<noteId>/<file>` → absolute path, or null. Does not check existence. */
  resolveUrl: (rawUrl: string) => string | null;
};

export const NOTE_ASSETS_DIR = join('notes', 'assets');

export function createNoteAssetStore(directory: string): NoteAssetStore {
  const root = join(directory, NOTE_ASSETS_DIR);
  const noteDir = (noteId: string) => join(root, noteId);

  return {
    async save(noteId, bytes) {
      if (!NOTE_ASSET_ID_RE.test(noteId)) return { ok: false, kind: 'invalid', message: 'Invalid note id' };
      if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
        return { ok: false, kind: 'invalid', message: 'The file is empty' };
      }
      const ext = sniffNoteAsset(bytes);
      if (!ext) {
        return {
          ok: false,
          kind: 'unsupported',
          message: 'Only PNG, JPEG, GIF and WebP images and MP4, WebM and MOV videos can be added to a note',
        };
      }
      const media = noteAssetMedia(ext);
      const cap = media === 'video' ? NOTE_VIDEO_MAX_BYTES : NOTE_IMAGE_MAX_BYTES;
      if (bytes.length > cap) {
        return {
          ok: false,
          kind: 'too-large',
          message: `That ${media} is larger than ${Math.round(cap / (1024 * 1024))} MB`,
        };
      }
      const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 32);
      const fileName = `${hash}.${ext}`;
      const dir = noteDir(noteId);
      const target = join(dir, fileName);
      try {
        await mkdir(dir, { recursive: true });
        const exists = await stat(target).then(
          (s) => s.isFile() && s.size === bytes.length,
          () => false,
        );
        if (!exists) {
          const tmp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
          try {
            await writeFile(tmp, bytes, { flag: 'wx' });
            await rename(tmp, target);
          } catch (error) {
            await rm(tmp, { force: true });
            throw error;
          }
        }
      } catch (error) {
        return { ok: false, kind: 'error', message: `Could not save the ${media}: ${(error as Error).message}` };
      }
      return { ok: true, ref: noteAssetUrl(noteId, fileName), media };
    },

    async removeNote(noteId) {
      if (!NOTE_ASSET_ID_RE.test(noteId)) return;
      await rm(noteDir(noteId), { recursive: true, force: true }).catch(() => {});
    },

    resolveUrl(rawUrl) {
      const parsed = parseNoteAssetUrl(rawUrl);
      return parsed ? join(noteDir(parsed.noteId), parsed.fileName) : null;
    },
  };
}
