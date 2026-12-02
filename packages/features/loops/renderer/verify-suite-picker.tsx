import type { TestSuite, TestTrustStatus } from '@midnite/studio-shared';
import { useQuery } from '@tanstack/react-query';

import { bridge } from '@midnite/studio-frame';

import type { LoopsSelectOption } from './host';
import { IconSelect } from './loops-chrome';

/** The "No check" option's id — the default, and what `null` in the store reads as. */
export const NO_CHECK = '__no-check__';

type SuiteWithTrust = { suite: TestSuite; trusted: boolean };

/**
 * The repo's detected suites with their trust, through the same two channels
 * the Tests view reads — discovery runs nothing, so asking is free. Only while
 * the Check section is on screen for a verifiable loop.
 */
function useSuites(repoId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['loop-verify-suites', repoId] as const,
    enabled: enabled && repoId !== null,
    staleTime: 30_000,
    queryFn: async (): Promise<SuiteWithTrust[]> => {
      const api = bridge();
      if (!api || !repoId) return [];
      const discovery = await api.tests.discover({ repoId });
      const suites = discovery.packages.flatMap((pkg) => pkg.suites);
      return Promise.all(
        suites.map(async (suite) => {
          const status: TestTrustStatus = await api.tests
            .trustStatus({ repoId, suiteId: suite.id })
            .catch(() => ({ state: 'untrusted' as const, trustedAt: null }));
          return { suite, trusted: status.state === 'trusted' };
        }),
      );
    },
  });
}

/**
 * The options, pure. "No check" leads and is the default. An untrusted suite is
 * listed but cannot be picked: it says to grant it in the Tests view, whose
 * trust prompt is the one consent surface — this picker never grants.
 */
export function verifySuiteOptions(suites: readonly SuiteWithTrust[]): LoopsSelectOption[] {
  return [
    { id: NO_CHECK, label: 'No check' },
    ...suites.map(({ suite, trusted }) => ({
      id: suite.id,
      label: suite.packageName ? `${suite.packageName} · ${suite.name}` : suite.name,
      hint: suite.displayCommand,
      ...(trusted ? {} : { isDisabled: true, disabledReason: 'Not trusted — trust this suite in the Tests view first.' }),
    })),
  ];
}

/**
 * The value the select shows: the saved suite while it is still detected —
 * trusted or not, because the run still names it and main will record an
 * untrusted one as "Unchecked", so the select must not claim "No check" — and
 * "No check" once it is gone or none was picked.
 */
export function resolveVerifyValue(saved: string | null, suites: readonly SuiteWithTrust[]): string {
  if (!saved) return NO_CHECK;
  return suites.some((entry) => entry.suite.id === saved) ? saved : NO_CHECK;
}

export function VerifySuitePicker({
  repoId,
  suiteId,
  onSuite,
}: {
  repoId: string | null;
  suiteId: string | null;
  onSuite: (suiteId: string | null) => void;
}) {
  const suites = useSuites(repoId, true);
  const data = suites.data ?? [];
  return (
    <div className="flex flex-col gap-1" data-testid="loop-verify-picker">
      <IconSelect
        ariaLabel="Check with"
        menuInPortal
        isDisabled={repoId === null}
        options={verifySuiteOptions(data)}
        value={resolveVerifyValue(suiteId, data)}
        onChange={(id) => onSuite(id === NO_CHECK ? null : id)}
      />
      <p className="text-[10px] text-muted-foreground">
        When an iteration ends, run this suite against the tree as the agent left it. Nothing is
        stashed, checked out or committed.
      </p>
    </div>
  );
}
