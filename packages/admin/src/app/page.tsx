import { orSignOut, requireAdmin } from '../lib/session';
import { Failed } from './result';

export const dynamic = 'force-dynamic';

export default async function OverviewPage() {
  const { api } = await requireAdmin();
  const result = orSignOut(await api.overview());
  if (!result.ok) return <main><h1>Overview</h1><Failed result={result} /></main>;
  const o = result.data;
  const cards: [string, number][] = [
    ['Users', o.users],
    ['Tenants', o.tenants],
    ['Active Pro', o.activeSubscriptionsByPlan.pro ?? 0],
    ['Active Team', o.activeSubscriptionsByPlan.team ?? 0],
    ['Active Free', o.activeSubscriptionsByPlan.free ?? 0],
    ['Unpaid invoices', o.unpaidInvoices],
    ['Sign-ups, last 7 days', o.signUpsLast7Days],
  ];
  return (
    <main>
      <h1>Overview</h1>
      <div className="cards">
        {cards.map(([label, n]) => (
          <div className="card" key={label}>
            <b>{n}</b>
            <span className="muted">{label}</span>
          </div>
        ))}
      </div>
    </main>
  );
}
