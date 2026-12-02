import { useState } from 'react';

import { FORGE_HOST_EGRESS_DEFAULT_HOSTS, ForgeHostRepoEgressSchema, forgeHostEgressHostValid, type ForgeHostRepoEgress } from '@midnite/studio-shared';

type Row = { repo: string; hosts: string };

const toRows = (list: readonly ForgeHostRepoEgress[] | undefined): Row[] => (list ?? []).map((r) => ({ repo: r.repo, hosts: r.hosts.join('\n') }));

/** One host per line (commas and spaces split too), trimmed and lower-cased; blank lines dropped. */
const splitHosts = (text: string): string[] => [...new Set(text.split(/[\s,]+/).map((h) => h.trim().toLowerCase()).filter((h) => h !== ''))];

/** The rows as settings, or the first problem in words. */
export function egressRowsParse(rows: readonly Row[]): { ok: true; value: ForgeHostRepoEgress[] } | { ok: false; message: string } {
  const value: ForgeHostRepoEgress[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const repo = row.repo.trim();
    const hosts = splitHosts(row.hosts);
    if (repo === '' && hosts.length === 0) continue;
    const bad = hosts.find((h) => !forgeHostEgressHostValid(h));
    if (bad !== undefined) return { ok: false, message: `“${bad}” is not a host name. Use names like crates.io, or .example.org for a domain and its subdomains. IP addresses and * are not allowed.` };
    const entry = { repo, hosts };
    if (!ForgeHostRepoEgressSchema.safeParse(entry).success) return { ok: false, message: `“${repo}” is not a repository. Use owner/name.` };
    if (seen.has(repo.toLowerCase())) return { ok: false, message: `${repo} is listed twice.` };
    seen.add(repo.toLowerCase());
    value.push(entry);
  }
  return { ok: true, value };
}

/**
 * Settings ▸ Midnite Git ▸ Actions runner ▸ egress allowlist (Phase 119 Theme E): the hosts a sandboxed job may
 * reach beyond the default list, recorded per repo. The proxy enforces the default list plus every repo's hosts
 * together, and the copy says so.
 */
export function RunnerEgressSection({
  egress,
  onSave,
  disabled,
}: {
  egress: readonly ForgeHostRepoEgress[] | undefined;
  onSave: (next: ForgeHostRepoEgress[]) => void;
  disabled?: boolean;
}) {
  const [rows, setRows] = useState<Row[]>(() => toRows(egress));
  const [problem, setProblem] = useState<string | null>(null);
  const update = (i: number, patch: Partial<Row>) => setRows((all) => all.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const save = () => {
    const parsed = egressRowsParse(rows);
    if (!parsed.ok) return setProblem(parsed.message);
    setProblem(null);
    onSave(parsed.value);
  };
  return (
    <div className="flex flex-col gap-2 pl-6" data-testid="git-settings-runner-egress">
      <span className="text-sm font-medium">Egress allowlist</span>
      <p className="text-xs opacity-70">
        Sandboxed jobs reach the local forge and these hosts only: {FORGE_HOST_EGRESS_DEFAULT_HOSTS.join(', ')}. Add the hosts a
        repo needs below. The proxy cannot tell repos apart yet, so a host added for one repo is open to every repo&apos;s jobs.
      </p>
      {rows.map((row, i) => (
        <div key={i} className="flex items-start gap-2">
          <input
            aria-label={`Repository ${i + 1}`}
            placeholder="owner/name"
            value={row.repo}
            onChange={(e) => update(i, { repo: e.target.value })}
            className="w-48 rounded border border-border bg-transparent px-2 py-1 text-sm"
          />
          <textarea
            aria-label={`Hosts for repository ${i + 1}`}
            placeholder={'crates.io\n.static.crates.io'}
            rows={2}
            value={row.hosts}
            onChange={(e) => update(i, { hosts: e.target.value })}
            className="min-w-0 flex-1 rounded border border-border bg-transparent px-2 py-1 font-mono text-xs"
          />
          <button
            type="button"
            aria-label={`Remove repository ${i + 1}`}
            className="rounded border border-border px-2 py-1 text-xs hover:bg-accent"
            onClick={() => setRows((all) => all.filter((_, j) => j !== i))}
          >
            Remove
          </button>
        </div>
      ))}
      {problem ? (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      ) : null}
      <div className="flex gap-2">
        <button type="button" disabled={disabled} className="w-fit rounded border border-border px-3 py-1 text-sm hover:bg-accent" onClick={() => setRows((all) => [...all, { repo: '', hosts: '' }])}>
          Add repository
        </button>
        <button type="button" disabled={disabled} className="w-fit rounded border border-border px-3 py-1 text-sm hover:bg-accent" onClick={save}>
          Save allowlist
        </button>
      </div>
      <p className="text-xs opacity-70">A change applies the next time the runner starts.</p>
    </div>
  );
}
