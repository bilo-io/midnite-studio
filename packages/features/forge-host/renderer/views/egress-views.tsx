import { useState } from 'react';

import {
  FORGE_HOST_EGRESS_DEFAULT_HOSTS,
  FORGE_HOST_EGRESS_RUNNER_LABEL,
  FORGE_HOST_EGRESS_MAX_HOSTS,
  FORGE_HOST_EGRESS_MAX_REPOS,
  ForgeHostRepoEgressSchema,
  forgeHostEgressHostValid,
  type ForgeHostRepoEgress,
} from '@midnite/studio-shared';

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
    if (repo === '') return { ok: false, message: 'A row has hosts but no repository. Use owner/name.' };
    const bad = hosts.find((h) => !forgeHostEgressHostValid(h));
    if (bad !== undefined)
      return {
        ok: false,
        message: `“${bad}” cannot be allowed. Use a public host name like crates.io, or .example.org for a domain and its subdomains. IP addresses, *, local or internal names, and a whole shared suffix (.github.io, .co.uk) are refused.`,
      };
    if (hosts.length > 100) return { ok: false, message: `${repo} has ${hosts.length} hosts; at most 100 per repository.` };
    const entry = { repo, hosts };
    if (!ForgeHostRepoEgressSchema.safeParse(entry).success) return { ok: false, message: `“${repo}” is not a repository. Use owner/name.` };
    if (seen.has(repo.toLowerCase())) return { ok: false, message: `${repo} is listed twice.` };
    seen.add(repo.toLowerCase());
    value.push(entry);
  }
  if (value.length > FORGE_HOST_EGRESS_MAX_REPOS) return { ok: false, message: `At most ${FORGE_HOST_EGRESS_MAX_REPOS} repositories.` };
  const total = value.reduce((n, r) => n + r.hosts.length, 0);
  if (total > FORGE_HOST_EGRESS_MAX_HOSTS) return { ok: false, message: `${total} hosts in all; at most ${FORGE_HOST_EGRESS_MAX_HOSTS}.` };
  return { ok: true, value };
}

/**
 * Settings ▸ Midnite Git ▸ Actions runner ▸ egress allowlist (Phase 119 Theme E): the hosts a sandboxed job may
 * reach beyond the default list, per repo. Each repo with hosts gets its own runner whose jobs carry that repo's
 * proxy credential, so one repo's hosts are never open to another repo's jobs; the copy says how a job asks for it.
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
  // What the proxy allows each repo's own jobs beyond the defaults; no other repo's jobs get these.
  const perRepo = rows
    .map((r) => ({ repo: r.repo.trim(), added: [...new Set(splitHosts(r.hosts))].filter((h) => !FORGE_HOST_EGRESS_DEFAULT_HOSTS.includes(h)).sort() }))
    .filter((r) => r.repo !== '' && r.added.length > 0);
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
        repo needs below. Each repo listed gets its own runner, and only that repo&apos;s jobs reach its hosts. A job asks for
        them with <code>runs-on: [ubuntu-latest, {FORGE_HOST_EGRESS_RUNNER_LABEL}]</code>; on the shared runner it gets the
        default hosts only.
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
      <p className="text-xs" data-testid="git-settings-runner-egress-effective">
        {`Every sandboxed job: the ${FORGE_HOST_EGRESS_DEFAULT_HOSTS.length} default hosts.`}
        {perRepo.map((r) => ` ${r.repo}'s own jobs: plus ${r.added.join(', ')}.`).join('')}
      </p>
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
