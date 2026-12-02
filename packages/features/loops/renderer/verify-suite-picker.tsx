import type { TestSuite, TestTrustStatus } from '@midnite/studio-shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { bridge } from '@midnite/studio-frame';

import { useLoopsHost, type LoopsSelectOption } from './host';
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
 * The options, pure. "No check" leads and is the default. This picker never
 * grants trust: with `inlineTrust` (the host renders the tests feature's trust
 * prompt) an untrusted suite is choosable and choosing it opens that prompt;
 * without it the suite is listed disabled and points at the Tests view.
 */
export function verifySuiteOptions(
  suites: readonly SuiteWithTrust[],
  { inlineTrust = false }: { inlineTrust?: boolean } = {},
): LoopsSelectOption[] {
  return [
    { id: NO_CHECK, label: 'No check' },
    ...suites.map(({ suite, trusted }) => {
      const label = suite.packageName ? `${suite.packageName} · ${suite.name}` : suite.name;
      if (trusted) return { id: suite.id, label, hint: suite.displayCommand };
      if (inlineTrust) return { id: suite.id, label: `${label} (not trusted)`, hint: suite.displayCommand };
      return {
        id: suite.id,
        label,
        hint: suite.displayCommand,
        isDisabled: true,
        disabledReason: 'Not trusted — trust this suite in the Tests view first.',
      };
    }),
  ];
}

/**
 * What a pick does, pure: a trusted suite (or No check) is saved at once; an
 * untrusted one is not saved — it waits on the trust prompt, and is saved only
 * once the grant comes back.
 */
export function resolveVerifyPick(
  id: string,
  suites: readonly SuiteWithTrust[],
): { save: string | null } | { awaitTrust: string } {
  if (id === NO_CHECK) return { save: null };
  const entry = suites.find((s) => s.suite.id === id);
  if (entry && !entry.trusted) return { awaitTrust: id };
  return { save: id };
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
  const host = useLoopsHost();
  const client = useQueryClient();
  const suites = useSuites(repoId, true);
  const data = suites.data ?? [];
  const renderTrust = host.renderSuiteTrustPrompt;
  // The untrusted suite picked and waiting on its grant; also shown for a saved suite whose grant lapsed.
  const [pending, setPending] = useState<string | null>(null);
  const lapsed = data.find((entry) => entry.suite.id === suiteId && !entry.trusted)?.suite.id ?? null;
  const prompting = data.find((entry) => entry.suite.id === (pending ?? lapsed) && !entry.trusted)?.suite ?? null;
  return (
    <div className="flex flex-col gap-1" data-testid="loop-verify-picker">
      <IconSelect
        ariaLabel="Check with"
        menuInPortal
        isDisabled={repoId === null}
        options={verifySuiteOptions(data, { inlineTrust: renderTrust !== undefined })}
        value={pending ?? resolveVerifyValue(suiteId, data)}
        onChange={(id) => {
          const pick = resolveVerifyPick(id, data);
          if ('awaitTrust' in pick) {
            setPending(pick.awaitTrust);
            return;
          }
          setPending(null);
          onSuite(pick.save);
        }}
      />
      {renderTrust && repoId && prompting
        ? renderTrust({
            repoId,
            suite: prompting,
            onTrusted: () => {
              setPending(null);
              onSuite(prompting.id);
              void client.invalidateQueries({ queryKey: ['loop-verify-suites', repoId] });
            },
          })
        : null}
      <p className="text-[10px] text-muted-foreground">
        When an iteration ends, run this suite against the tree as the agent left it. Nothing is
        stashed, checked out or committed.
      </p>
    </div>
  );
}
