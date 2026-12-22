'use client';

import type { AdminConfigVersion } from '@midnite/studio-shared/admin-config';

/** Every published version, newest first. Roll back copies one into the draft; Publish then serves it. */
export function VersionsTab({ versions, error, live, pending, onRollback }: { versions: AdminConfigVersion[]; error: string | null; live: number; pending: boolean; onRollback: (version: number) => void }) {
  if (error) return <p role="alert" className="error">{error}</p>;
  if (versions.length === 0) return <p className="muted">Nothing published yet: apps run on their built-in defaults.</p>;
  return (
    <table>
      <thead><tr><th>Version</th><th>Published (UTC)</th><th>By</th><th /></tr></thead>
      <tbody>
        {versions.map((v) => (
          <tr key={v.version}>
            <td>
              v{v.version} {v.version === live ? <span className="badge">live</span> : null}
            </td>
            <td>{v.publishedAt.slice(0, 16).replace('T', ' ')}</td>
            <td>{v.publishedByEmail ?? <code>{v.publishedBy}</code>}</td>
            <td>
              <button type="button" disabled={pending} onClick={() => onRollback(v.version)}>
                Roll back to v{v.version}
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
