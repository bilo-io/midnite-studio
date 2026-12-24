import { orSignOut, requireAdmin } from '../../../lib/session';
import { Failed, when } from '../../result';
import { DeleteUser, RevokeSessions } from './user-actions';

export const dynamic = 'force-dynamic';

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { api } = await requireAdmin();
  const result = orSignOut(await api.getUser(id));
  if (!result.ok) return <main><h1>User</h1><Failed result={result} /></main>;
  const u = result.data;
  return (
    <main>
      <h1>{u.email}</h1>
      <table>
        <tbody>
          <tr><th>Name</th><td>{u.name ?? '—'}</td></tr>
          <tr><th>User id</th><td><code>{u.id}</code></td></tr>
          <tr><th>Joined</th><td>{when(u.createdAt)}</td></tr>
          <tr><th>Email verified</th><td>{u.emailVerified ? 'yes' : 'no'}</td></tr>
          <tr><th>Platform admin</th><td>{u.isPlatformAdmin ? 'yes (change with admin:grant / admin:revoke)' : 'no'}</td></tr>
          <tr><th>Active sessions</th><td>{u.activeSessions}</td></tr>
        </tbody>
      </table>

      <h2>Memberships</h2>
      <table>
        <thead><tr><th>Tenant</th><th>Kind</th><th>Role</th></tr></thead>
        <tbody>
          {u.memberships.map((m) => (
            <tr key={m.tenantId}>
              <td><a href={`/tenants/${m.tenantId}`}>{m.tenantName}</a>{m.tenantId === u.defaultTenantId ? <span className="muted"> (default)</span> : null}</td>
              <td>{m.tenantKind}</td>
              <td>{m.role}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Sessions</h2>
      <RevokeSessions userId={u.id} />
      <DeleteUser userId={u.id} email={u.email} />
    </main>
  );
}
