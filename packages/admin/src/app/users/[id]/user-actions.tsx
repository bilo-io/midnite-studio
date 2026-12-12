'use client';

import { useActionState } from 'react';

import { deleteUserAction, revokeSessionsAction, type ActionState } from './actions';

const initial: ActionState = { error: null };

export function RevokeSessions({ userId }: { userId: string }) {
  const [state, action, pending] = useActionState(revokeSessionsAction, initial);
  return (
    <form action={action} className="row">
      <input type="hidden" name="userId" value={userId} />
      <button type="submit" disabled={pending}>Revoke all sessions</button>
      {state.error ? <span className="error">{state.error}</span> : null}
      {state.done ? <span className="ok">{state.done}</span> : null}
    </form>
  );
}

export function DeleteUser({ userId, email }: { userId: string; email: string }) {
  const [state, action, pending] = useActionState(deleteUserAction, initial);
  return (
    <form action={action} className="danger-zone stack">
      <input type="hidden" name="userId" value={userId} />
      <strong>Delete user</strong>
      <span className="muted">
        Deletes the account, its personal workspace and every session. Type <code>{email}</code> to confirm.
      </span>
      <input name="confirmEmail" autoComplete="off" placeholder={email} required />
      {state.error ? <span className="error">{state.error}</span> : null}
      <button type="submit" className="danger" disabled={pending}>Delete user</button>
    </form>
  );
}
