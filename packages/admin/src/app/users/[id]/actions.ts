'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';

import { orSignOut, requireAdmin } from '../../../lib/session';

export interface ActionState {
  error: string | null;
  done?: string;
}

/** Revokes every session the user holds (app and admin). */
export async function revokeSessionsAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const userId = String(form.get('userId') ?? '');
  const { api } = await requireAdmin();
  const result = orSignOut(await api.revokeSessions(userId));
  if (!result.ok) return { error: result.message };
  revalidatePath(`/users/${userId}`);
  return { error: null, done: `Revoked ${result.data.revoked} session${result.data.revoked === 1 ? '' : 's'}.` };
}

/** Deletes the user once their email is typed back exactly. */
export async function deleteUserAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const userId = String(form.get('userId') ?? '');
  const confirmEmail = String(form.get('confirmEmail') ?? '');
  if (!confirmEmail) return { error: 'Type the user’s email to confirm.' };
  const { api } = await requireAdmin();
  const result = orSignOut(await api.deleteUser(userId, confirmEmail));
  if (!result.ok) return { error: result.message };
  redirect('/users');
}
