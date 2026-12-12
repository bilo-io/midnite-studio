import { orSignOut, requireAdmin } from '../../lib/session';
import { Failed, when } from '../result';

export const dynamic = 'force-dynamic';

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string; cursor?: string }> }) {
  const { q, cursor } = await searchParams;
  const { api } = await requireAdmin();
  const result = orSignOut(await api.listUsers(q, cursor));
  return (
    <main>
      <h1>Users</h1>
      <form className="row" method="get">
        <label>
          Search email or name
          <input name="q" defaultValue={q ?? ''} />
        </label>
        <button type="submit">Search</button>
      </form>
      {!result.ok ? (
        <Failed result={result} />
      ) : (
        <>
          <table>
            <thead>
              <tr><th>Email</th><th>Name</th><th>Admin</th><th>Joined</th></tr>
            </thead>
            <tbody>
              {result.data.items.map((u) => (
                <tr key={u.id}>
                  <td><a href={`/users/${encodeURIComponent(u.id)}`}>{u.email}</a></td>
                  <td>{u.name ?? '—'}</td>
                  <td>{u.isPlatformAdmin ? 'yes' : ''}</td>
                  <td>{when(u.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {result.data.items.length === 0 ? <p className="muted">No users.</p> : null}
          {result.data.nextCursor ? (
            <p>
              <a href={`/users?${new URLSearchParams({ ...(q ? { q } : {}), cursor: result.data.nextCursor })}`}>Next page →</a>
            </p>
          ) : null}
        </>
      )}
    </main>
  );
}
