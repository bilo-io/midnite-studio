import { open, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { randomBytes } from 'node:crypto';

import {
  failure,
  SCIENCE_NOTEBOOK_IMPORT_MAX_BYTES,
  type GitOpResult,
  type ScienceExportFormat,
  type ScienceImportFormat,
} from '@midnite/studio-shared';

import type { ShowOpenDialog } from './context';

/**
 * A notebook leaving and entering the app as a file (Phase 158 Theme E). Main only moves text between a picked
 * file and the renderer: building and parsing the document is the renderer's, and nothing here interprets it.
 */

/**
 * Electron's `dialog.showSaveDialog` shape, so the host passes `(o) => dialog.showSaveDialog(win, o)`
 * without this module importing `electron`.
 */
export type ShowSaveDialog = (opts: {
  defaultPath: string;
  filters: { name: string; extensions: string[] }[];
}) => Promise<{ canceled: boolean; filePath?: string }>;

const EXPORT_FILTERS: Record<ScienceExportFormat, { name: string; extensions: string[] }> = {
  md: { name: 'Markdown', extensions: ['md'] },
  html: { name: 'Web page', extensions: ['html'] },
  json: { name: 'Midnite notebook', extensions: ['json'] },
};

const IMPORT_FORMATS: Record<string, ScienceImportFormat> = { '.md': 'md', '.markdown': 'md', '.ipynb': 'ipynb', '.json': 'json' };

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** A notebook title as a bare file name: no separators, no control characters, no leading dot. */
export function exportFileName(suggested: string, format: ScienceExportFormat): string {
  const stem = suggested
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 100)
    .trim();
  return `${stem === '' ? 'notebook' : stem}.${format}`;
}

/** Asks where to save, then writes the document there. Answers with the file's name, never its path. */
export async function exportNotebook(
  showSaveDialog: ShowSaveDialog | undefined,
  req: { format: ScienceExportFormat; content: string; suggestedName: string },
): Promise<GitOpResult<{ name: string } | { cancelled: true }>> {
  if (showSaveDialog === undefined) return failure('No save dialog available');
  try {
    const picked = await showSaveDialog({ defaultPath: exportFileName(req.suggestedName, req.format), filters: [EXPORT_FILTERS[req.format]] });
    if (picked.canceled || !picked.filePath) return { ok: true, value: { cancelled: true } };
    // Beside the target and renamed over it, so a failed write leaves an existing file whole. Not the runtime's
    // `writePrivateFile`: that one tightens the parent folder to 0700, and this folder is the user's own.
    const tmp = join(dirname(picked.filePath), `.${basename(picked.filePath)}.${randomBytes(4).toString('hex')}.tmp`);
    try {
      await writeFile(tmp, req.content, 'utf8');
      await rename(tmp, picked.filePath);
    } catch (e) {
      await rm(tmp, { force: true }).catch(() => undefined);
      throw e;
    }
    return { ok: true, value: { name: basename(picked.filePath) } };
  } catch (e) {
    return failure(messageOf(e));
  }
}

/** Reads at most `max` bytes, or null when the file holds more. Bounded by what is read, not only by its stated size. */
async function readUpTo(path: string, max: number): Promise<Buffer | null> {
  const file = await open(path, 'r');
  try {
    if ((await file.stat()).size > max) return null;
    const chunks: Buffer[] = [];
    let total = 0;
    for (;;) {
      const chunk = Buffer.alloc(Math.min(1024 * 1024, max + 1 - total));
      const { bytesRead } = await file.read(chunk, 0, chunk.length);
      if (bytesRead === 0) return Buffer.concat(chunks);
      total += bytesRead;
      if (total > max) return null;
      chunks.push(chunk.subarray(0, bytesRead));
    }
  } finally {
    await file.close();
  }
}

/** Asks for a `.md`, `.ipynb` or `.json` file and answers with its text; one over 10 MB is refused unread. */
export async function importNotebook(
  showOpenDialog: ShowOpenDialog | undefined,
): Promise<GitOpResult<{ name: string; format: ScienceImportFormat; text: string } | { cancelled: true }>> {
  if (showOpenDialog === undefined) return failure('No file picker available');
  try {
    const picked = await showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Notebooks', extensions: ['md', 'markdown', 'ipynb', 'json'] }] });
    const path = picked.filePaths[0];
    if (picked.canceled || path === undefined) return { ok: true, value: { cancelled: true } };
    const format = IMPORT_FORMATS[extname(path).toLowerCase()];
    if (format === undefined) return failure('Unsupported file type');
    const bytes = await readUpTo(path, SCIENCE_NOTEBOOK_IMPORT_MAX_BYTES);
    if (bytes === null) return failure('Larger than 10 MB');
    return { ok: true, value: { name: basename(path), format, text: bytes.toString('utf8') } };
  } catch (e) {
    return failure(messageOf(e));
  }
}
