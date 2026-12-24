import { bridge } from '@midnite/studio-frame';

/**
 * The notes view's side of inline images and videos (Notes unit C): the upload
 * port the block editor takes, and the helpers the code editor's drop/paste
 * target uses. Kept out of `block-editor/` so the view does not pull the editor's
 * lazy chunk in to handle a drop in code mode.
 */

export type MediaUploadResult = { ok: true; ref: string; media: 'image' | 'video' } | { ok: false; message: string };

export type NoteMediaPort = {
  upload: (file: File) => Promise<MediaUploadResult>;
};

/** Files a drop or paste carries that a note can embed, in order. Main re-checks the bytes. */
export function mediaFiles(list: FileList | readonly File[] | null | undefined): File[] {
  if (!list) return [];
  return Array.from(list).filter((f) => f.type.startsWith('image/') || f.type.startsWith('video/'));
}

/**
 * The port for one note: reads the file and hands the bytes to main's
 * `notes.saveAsset`, which answers the ref. Undefined when the bridge has no such
 * call (a host that stores no assets), so the editor turns uploads off.
 */
export function noteMediaPort(noteId: string): NoteMediaPort | undefined {
  const api = bridge();
  if (typeof api?.notes?.saveAsset !== 'function') return undefined;
  return {
    upload: async (file) => {
      try {
        const bytes = new Uint8Array(await readBytes(file));
        const r = await api.notes.saveAsset({ noteId, name: file.name, bytes });
        return r.ok ? r : { ok: false, message: r.message };
      } catch (error) {
        return { ok: false, message: `Could not add ${file.name}: ${(error as Error).message}` };
      }
    },
  };
}

/** `Blob.arrayBuffer`, with a `FileReader` fallback for environments that lack it (jsdom). */
function readBytes(file: Blob): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsArrayBuffer(file);
  });
}

/** The markdown line a saved asset is embedded with. */
export function mediaLine(ref: string, alt = ''): string {
  return `![${alt.replace(/[[\]\n]/g, '')}](${ref})`;
}

/** `body` with `lines` appended as their own paragraphs — the code editor has no caret we can reach. */
export function appendMediaLines(body: string, lines: readonly string[]): string {
  if (lines.length === 0) return body;
  const block = lines.join('\n\n');
  if (body.trim() === '') return `${block}\n`;
  const base = body.replace(/\n*$/, '');
  return `${base}\n\n${block}\n`;
}
