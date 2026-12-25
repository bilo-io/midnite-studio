import type { ForgeHostRunnerSandboxStatus } from '@midnite/studio-shared';

type Guarantee = ForgeHostRunnerSandboxStatus['guarantees'][number];

const STATUS_LABEL: Record<Guarantee['status'], string> = {
  enforced: 'enforced',
  advisory: 'advisory',
  off: 'off',
  'not-enforceable': 'not enforceable',
};

const STATE_COPY: Record<ForgeHostRunnerSandboxStatus['state'], string> = {
  applied: 'The sandbox is on, with the saved settings.',
  pending: 'The running runner was started with earlier settings, so the sandbox settings you saved do not apply yet. Stop and start the forge to apply them.',
  'not-running': 'The sandbox is on. No sandboxed runner is running.',
};

/** What the sandbox gives a job on this runtime (Theme E), with what it cannot enforce said outright. */
export function RunnerSandboxSummary({ sandbox }: { sandbox: ForgeHostRunnerSandboxStatus }) {
  const cannot = sandbox.guarantees.filter((g) => g.status === 'not-enforceable').length;
  return (
    <div className="mt-2 flex flex-col gap-1" data-testid="runner-sandbox" data-state={sandbox.state}>
      <span role={sandbox.state === 'pending' ? 'status' : undefined} className={sandbox.state === 'pending' ? 'text-destructive' : undefined}>
        {STATE_COPY[sandbox.state]}
      </span>
      <details>
        <summary className="cursor-pointer">
          What the sandbox enforces{cannot > 0 ? ` (${cannot} not enforceable here)` : ''}
        </summary>
        <p className="opacity-70">Experimental: checked against the generated configuration, not yet on a live runtime.</p>
        <ul className="ml-4 list-disc">
          {sandbox.guarantees.map((g) => (
            <li key={g.id} data-status={g.status}>
              <b>{STATUS_LABEL[g.status]}</b>: {g.note}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
