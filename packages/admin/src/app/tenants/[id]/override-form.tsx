'use client';

import { PLAN_IDS, SUBSCRIPTION_STATUSES } from '@midnite/studio-shared/account';
import { useActionState } from 'react';

import { overrideAction, type OverrideState } from './actions';

export function OverrideForm({ tenantId, hasStripe }: { tenantId: string; hasStripe: boolean }) {
  const [state, action, pending] = useActionState<OverrideState, FormData>(overrideAction, { error: null });
  return (
    <form action={action} className="stack">
      <input type="hidden" name="tenantId" value={tenantId} />
      <div className="row">
        <label>
          Plan
          <select name="planId" defaultValue="pro">
            {PLAN_IDS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label>
          Status
          <select name="status" defaultValue="active">
            {SUBSCRIPTION_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label>
          End date (optional)
          <input type="date" name="endDate" />
        </label>
      </div>
      <label>
        Reason (required — it goes in the audit log)
        <textarea name="statusReason" required minLength={3} maxLength={500} rows={2} />
      </label>
      {hasStripe ? (
        <label style={{ flexDirection: 'row', gap: '0.5rem' }}>
          <input type="checkbox" name="cancelStripe" /> Cancel the live Stripe subscription first
        </label>
      ) : null}
      {state.error ? <p role="alert" className="error">{state.error}</p> : null}
      {state.done ? <p className="ok">{state.done}</p> : null}
      <button type="submit" disabled={pending}>Override plan</button>
    </form>
  );
}
