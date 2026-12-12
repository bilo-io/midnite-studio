import { orSignOut, requireAdmin } from '../../../lib/session';
import { Failed, money, when } from '../../result';
import { OverrideForm } from './override-form';

export const dynamic = 'force-dynamic';

export default async function TenantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { api } = await requireAdmin();
  const result = orSignOut(await api.getTenant(id));
  if (!result.ok) return <main><h1>Tenant</h1><Failed result={result} /></main>;
  const t = result.data;
  const sub = t.subscription;
  return (
    <main>
      <h1>{t.name} <span className="muted">· {t.kind}</span></h1>
      <p className="muted">Created {when(t.createdAt)} · <code>{t.id}</code></p>

      <h2>Members</h2>
      <table>
        <thead><tr><th>Email</th><th>Name</th><th>Role</th></tr></thead>
        <tbody>
          {t.members.map((m) => (
            <tr key={m.userId}>
              <td><a href={`/users/${encodeURIComponent(m.userId)}`}>{m.email}</a></td>
              <td>{m.name ?? '—'}</td>
              <td>{m.role}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Subscription</h2>
      {sub ? (
        <table>
          <tbody>
            <tr><th>Plan</th><td>{sub.planId}</td></tr>
            <tr><th>Status</th><td>{sub.status}{sub.statusReason ? <span className="muted"> — {sub.statusReason}</span> : null}</td></tr>
            <tr><th>Source</th><td>{sub.source}{sub.hasStripeSubscription ? ' (Stripe subscription on file)' : ''}</td></tr>
            <tr><th>Seats</th><td>{sub.seats}</td></tr>
            <tr><th>Period</th><td>{when(sub.startDate)} → {when(sub.endDate)}{sub.cancelAtPeriodEnd ? ' (cancels at period end)' : ''}</td></tr>
          </tbody>
        </table>
      ) : (
        <p className="muted">No subscription.</p>
      )}

      <h2>Payment methods</h2>
      {t.paymentMethods.length === 0 ? <p className="muted">None on file.</p> : (
        <ul>
          {t.paymentMethods.map((pm, i) => (
            <li key={i}>
              {pm.brand ?? 'card'} ••••{pm.last4 ?? '????'}
              {pm.expMonth && pm.expYear ? <span className="muted"> · exp {String(pm.expMonth).padStart(2, '0')}/{pm.expYear}</span> : null}
              {pm.isDefault ? <span className="muted"> · default</span> : null}
            </li>
          ))}
        </ul>
      )}

      <h2>Invoices</h2>
      {t.invoices.length === 0 ? <p className="muted">None.</p> : (
        <table>
          <thead><tr><th>Period</th><th>Status</th><th>Due</th><th>Paid</th><th></th></tr></thead>
          <tbody>
            {t.invoices.map((inv) => (
              <tr key={inv.id}>
                <td>{when(inv.periodStart)} → {when(inv.periodEnd)}</td>
                <td>{inv.status}</td>
                <td>{money(inv.amountDue, inv.currency)}</td>
                <td>{money(inv.amountPaid, inv.currency)}</td>
                <td>{inv.hostedInvoiceUrl?.startsWith('https://') ? <a href={inv.hostedInvoiceUrl} target="_blank" rel="noreferrer noopener">Invoice</a> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>Override plan</h2>
      <OverrideForm tenantId={t.id} hasStripe={sub?.source === 'stripe' && sub.hasStripeSubscription} />
    </main>
  );
}
