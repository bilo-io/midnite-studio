import { PLAN_IDS, PlanIdSchema, SUBSCRIPTION_STATUSES, SubscriptionStatusSchema } from '@midnite/studio-shared/account';

import { orSignOut, requireAdmin } from '../../lib/session';
import { Failed, when } from '../result';

export const dynamic = 'force-dynamic';

export default async function SubscriptionsPage({ searchParams }: { searchParams: Promise<{ plan?: string; status?: string }> }) {
  const raw = await searchParams;
  const plan = PlanIdSchema.safeParse(raw.plan).data;
  const status = SubscriptionStatusSchema.safeParse(raw.status).data;
  const { api } = await requireAdmin();
  const result = orSignOut(await api.listSubscriptions({ plan, status }));
  return (
    <main>
      <h1>Subscriptions</h1>
      <form className="row" method="get">
        <label>
          Plan
          <select name="plan" defaultValue={plan ?? ''}>
            <option value="">any</option>
            {PLAN_IDS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label>
          Status
          <select name="status" defaultValue={status ?? ''}>
            <option value="">any</option>
            {SUBSCRIPTION_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <button type="submit">Filter</button>
      </form>
      {!result.ok ? <Failed result={result} /> : (
        <>
        {result.data.truncated ? <p className="muted">Showing the 200 most recently changed; filter to narrow the list.</p> : null}
        <table>
          <thead><tr><th>Tenant</th><th>Plan</th><th>Status</th><th>Source</th><th>Seats</th><th>Ends</th></tr></thead>
          <tbody>
            {result.data.items.map((s) => (
              <tr key={s.tenantId}>
                <td><a href={`/tenants/${s.tenantId}`}>{s.tenantName}</a></td>
                <td>{s.planId}</td>
                <td>{s.status}</td>
                <td>{s.source}</td>
                <td>{s.seats}</td>
                <td>{when(s.endDate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </>
      )}
    </main>
  );
}
