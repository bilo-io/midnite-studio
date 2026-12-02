import { useState } from 'react';

import type { ForgeHostCreatedUser, ForgeHostExposureStatus, ForgeHostRemoteRunnerSetup } from '@midnite/studio-shared';

import { forgeHostBridge, unwrap } from '../data/use-forge-host';

/**
 * The dashboard's reachability tile (Phase 119 Theme K): the URL other machines open, Git over SSH, the local CA's
 * fingerprint and how to trust it (LAN), the hardening advice, and the two things you do for other people: add an
 * account and register a runner on another machine. Rendered only while exposure is on.
 */
export function ReachabilitySummary({ exposure }: { exposure: ForgeHostExposureStatus }) {
  return (
    <div className="flex flex-col gap-2" data-testid="forge-reach">
      <span className="block">
        {exposure.mode === 'tailscale' ? 'Tailscale' : 'Local network'}: <code data-testid="forge-reach-url">{exposure.url}</code>
      </span>
      <span className="block" data-testid="forge-reach-ssh">
        {exposure.sshUrl ? (
          <>
            Git over SSH: <code>{exposure.sshUrl}</code>
          </>
        ) : (
          'Git over SSH: off'
        )}
      </span>
      {exposure.caFingerprint ? (
        <span className="block break-all" data-testid="forge-reach-fingerprint">
          CA fingerprint (SHA-256): <code>{exposure.caFingerprint}</code>
        </span>
      ) : null}
      {exposure.trustSteps?.length ? (
        <details data-testid="forge-reach-trust">
          <summary className="cursor-pointer">Trust this forge on another machine</summary>
          <ol className="ml-4 list-decimal">
            {exposure.trustSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </details>
      ) : null}
      <ul className="ml-4 list-disc opacity-80" aria-label="Security advice">
        {exposure.advice.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <AddPerson />
      <RemoteRunner />
    </div>
  );
}

const field = 'rounded-md border px-2 py-1 text-xs';

/** The admin creates an account (registration stays off). The one-time password is shown here and nowhere else. */
function AddPerson() {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [created, setCreated] = useState<ForgeHostCreatedUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const submit = async (): Promise<void> => {
    setError(null);
    setCreated(null);
    try {
      setCreated(unwrap(await forgeHostBridge()?.createForgeUser({ username: username.trim(), email: email.trim() })));
      setUsername('');
      setEmail('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <fieldset className="flex flex-col gap-1" data-testid="forge-add-person">
      <legend className="font-semibold">Add a person</legend>
      <input aria-label="New account username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username" className={field} />
      <input aria-label="New account email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" className={field} />
      <button type="button" className="self-start rounded px-2 py-1 hover:bg-accent" disabled={!username.trim() || !email.trim()} onClick={() => void submit()}>
        Create account
      </button>
      {created ? (
        <p role="status" data-testid="forge-created-user">
          Created <b>{created.username}</b>. One-time password: <code>{created.password}</code>. They must change it at first sign-in, then turn on two-factor.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

/** A runner on another machine registers over the exposed URL with a token scoped to one repository. */
function RemoteRunner() {
  const [repo, setRepo] = useState('');
  const [setup, setSetup] = useState<ForgeHostRemoteRunnerSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const submit = async (): Promise<void> => {
    setError(null);
    setSetup(null);
    const [owner, name, ...rest] = repo.trim().split('/');
    if (!owner || !name || rest.length > 0) return setError('Enter the repository as owner/name.');
    try {
      setSetup(unwrap(await forgeHostBridge()?.remoteRunnerSetup({ owner, repo: name })));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <fieldset className="flex flex-col gap-1" data-testid="forge-remote-runner">
      <legend className="font-semibold">Runner on another machine</legend>
      <input aria-label="Repository for the remote runner" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/repo" className={field} />
      <button type="button" className="self-start rounded px-2 py-1 hover:bg-accent" disabled={!repo.trim()} onClick={() => void submit()}>
        Get registration steps
      </button>
      {setup ? (
        <ol className="ml-4 list-decimal break-all" data-testid="forge-runner-steps">
          {setup.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
