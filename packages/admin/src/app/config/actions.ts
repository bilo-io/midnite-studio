'use server';

import { CONFIG_UPLOAD_MAX_BYTES, validateDraft } from '@midnite/studio-shared/admin-config';
import { revalidatePath } from 'next/cache';

import { orSignOut, requireAdmin } from '../../lib/session';

// The /config editor's server actions (Phase 157 Theme F). Each validates with
// the shared schemas before it calls the server, which validates again: the
// editor shows field-level errors, the server is the one that refuses.

export type ActionResult = { ok: true; message: string } | { ok: false; message: string; errors?: Record<string, string> };

/** Saves the whole draft. Nothing is served until Publish. */
export async function saveDraftAction(draft: unknown): Promise<ActionResult> {
  const checked = validateDraft(draft);
  if (!checked.ok) return { ok: false, message: 'Fix the highlighted fields before saving.', errors: checked.errors };
  const { api } = await requireAdmin();
  const result = orSignOut(await api.saveConfigDraft(checked.draft));
  if (!result.ok) return { ok: false, message: result.message };
  revalidatePath('/config');
  return { ok: true, message: 'Draft saved. Publish to serve it.' };
}

export async function publishAction(): Promise<ActionResult> {
  const { api } = await requireAdmin();
  const result = orSignOut(await api.publishConfig());
  if (!result.ok) return { ok: false, message: result.message };
  revalidatePath('/config');
  return { ok: true, message: `Published version ${result.data.version}. Apps pick it up within about 5 minutes.` };
}

/** Copies a published version into the draft; the owner then publishes as usual. */
export async function rollbackAction(version: number): Promise<ActionResult> {
  if (!Number.isInteger(version) || version < 1) return { ok: false, message: 'Pick a version' };
  const { api } = await requireAdmin();
  const result = orSignOut(await api.rollbackConfig(version));
  if (!result.ok) return { ok: false, message: result.message };
  revalidatePath('/config');
  return { ok: true, message: `Version ${version} copied into the draft. Review it, then Publish.` };
}

export type UploadResult = { ok: true; url: string } | { ok: false; message: string };

/** Forwards one image to the server's upload route (which owns the Blob token). */
export async function uploadImageAction(form: FormData): Promise<UploadResult> {
  const file = form.get('file');
  if (!file || typeof file === 'string') return { ok: false, message: 'Choose an image' };
  if (file.size > CONFIG_UPLOAD_MAX_BYTES) return { ok: false, message: 'Images may be at most 512 KB' };
  const { api } = await requireAdmin();
  const result = orSignOut(await api.uploadConfigImage(file, file.name || 'image'));
  return result.ok ? { ok: true, url: result.data.url } : { ok: false, message: result.message };
}
