import { testSuiteFingerprint, type TestSuite } from '@midnite/studio-shared';

import { useTrustTestSuite } from './tests-queries';

/**
 * The trust prompt for one suite (Phase 94 Theme B) — the one consent surface a
 * suite's command is approved through. It shows the literal command and grants
 * through the same `tests.trust` call, keyed on the same fingerprint, as the
 * Tests view's "Trust and run". Exported so another feature can render it
 * through its host port (the loops Check picker does) without a second prompt.
 */
export function SuiteTrustPrompt({
  repoId,
  suite,
  onTrusted,
}: {
  repoId: string;
  suite: TestSuite;
  onTrusted?: () => void;
}) {
  const trust = useTrustTestSuite(repoId);
  const grant = async (): Promise<void> => {
    // A failed grant is shown below (`trust.isError`); the suite simply stays untrusted.
    const status = await trust
      .mutateAsync({ suiteId: suite.id, fingerprint: testSuiteFingerprint(suite) })
      .catch(() => null);
    if (status?.state === 'trusted') onTrusted?.();
  };
  return (
    <div
      role="group"
      aria-label="Trust this suite"
      data-testid="suite-trust-prompt"
      className="flex flex-col gap-1 rounded border border-border bg-muted/30 p-2 text-xs"
    >
      <span className="text-muted-foreground">Not trusted. Trusting it approves this exact command:</span>
      <code className="truncate font-mono" title={suite.displayCommand}>
        {suite.displayCommand}
      </code>
      <button
        type="button"
        className="self-start rounded border border-border px-2 py-0.5 hover:bg-muted disabled:opacity-50"
        disabled={trust.isPending}
        onClick={() => void grant()}
      >
        Trust suite
      </button>
      {trust.isError ? (
        <span role="alert" className="text-destructive">
          Could not trust this suite. It stays untrusted.
        </span>
      ) : null}
    </div>
  );
}
