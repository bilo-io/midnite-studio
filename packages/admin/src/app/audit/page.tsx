import { orSignOut, requireAdmin } from '../../lib/session';
import { Failed, when } from '../result';

export const dynamic = 'force-dynamic';

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ action?: string; actor?: string; cursor?: string }> }) {
  const { action, actor, cursor } = await searchParams;
  const { api } = await requireAdmin();
  const result = orSignOut(await api.listAudit({ action, actor, cursor }));
  const next = (c: string) => `/audit?${new URLSearchParams({ ...(action ? { action } : {}), ...(actor ? { actor } : {}), cursor: c })}`;
  return (
    <main>
      <h1>Audit log</h1>
      <form className="row" method="get">
        <label>
          Action
          <input name="action" defaultValue={action ?? ''} placeholder="subscription.override" />
        </label>
        <label>
          Actor user id
          <input name="actor" defaultValue={actor ?? ''} />
        </label>
        <button type="submit">Filter</button>
      </form>
      {!result.ok ? <Failed result={result} /> : (
        <>
          <table>
            <thead><tr><th>When</th><th>Action</th><th>Actor</th><th>Target</th><th>Detail</th></tr></thead>
            <tbody>
              {result.data.items.map((r) => (
                <tr key={r.id}>
                  <td>{when(r.at)}</td>
                  <td>{r.action}</td>
                  <td>{r.actorUserId ? <a href={`/users/${encodeURIComponent(r.actorUserId)}`}><code>{r.actorUserId}</code></a> : <span className="muted">system</span>}</td>
                  <td>{r.tenantId ? <a href={`/tenants/${r.tenantId}`}>{r.target}</a> : r.target}</td>
                  <td><code>{JSON.stringify(r.meta)}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
          {result.data.nextCursor ? <p><a href={next(result.data.nextCursor)}>Older →</a></p> : null}
        </>
      )}
    </main>
  );
}
