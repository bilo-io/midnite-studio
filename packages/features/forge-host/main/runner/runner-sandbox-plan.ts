import { createHash } from 'node:crypto';

import type { ForgeHostRepoEgress } from '@midnite/studio-shared';

import { runnerRunSpec, SANDBOX_RUNNER_LABELS, sandboxRepoRunnerLabels } from './runner-config';
import {
  egressPolicyNormalize,
  egressRepoGrants,
  SANDBOX_DEFAULT_EGRESS_ALLOWLIST,
  sandboxCapsResolve,
  sandboxExecutorSpec,
  sandboxHardeningResolve,
  sandboxProxySpec,
  sandboxRunnerConfig,
  sandboxSquidConfig,
  type EgressRepoGrant,
  type SandboxCaps,
  type SandboxHardening,
} from './runner-sandbox';

/**
 * What a start is told (Theme E). `allowlist` replaces the default list (tests); `repos` are the repos with hosts of
 * their own, each of which gets its own repo-scoped runner and proxy credential.
 */
export type SandboxChoice = {
  enabled: boolean;
  allowlist?: readonly string[];
  repos?: readonly ForgeHostRepoEgress[];
  caps?: Partial<SandboxCaps>;
  /** Opt-in job hardening (Theme E item 1); absent: off. */
  hardening?: SandboxHardening;
};

/** The settings resolved into what a sandbox start uses, before anything is written or run. */
export type SandboxPlan = {
  caps: SandboxCaps;
  hardening: SandboxHardening;
  allowlist: string[];
  /** One per repo with hosts of its own; each plan mints fresh secrets, which the fingerprint leaves out. */
  grants: EgressRepoGrant[];
  forgeUrl: string;
  forgeHost: string;
  forgePort: number;
};

/** Resolves a choice against the forge's URL, or says why it cannot be built. Pure but for the minted secrets. */
export function sandboxPlan(choice: SandboxChoice, forgeUrl: string): { ok: true; plan: SandboxPlan } | { ok: false; message: string } {
  const allowlist = egressPolicyNormalize(choice.allowlist ?? SANDBOX_DEFAULT_EGRESS_ALLOWLIST);
  if (!allowlist.ok) return { ok: false, message: `The egress allowlist has an invalid host: ${allowlist.invalid}` };
  const repoGrants = egressRepoGrants(choice.repos);
  if (!repoGrants.ok) return { ok: false, message: `The egress allowlist has an invalid host: ${repoGrants.invalid}` };
  const forge = new URL(forgeUrl);
  // The URL parser keeps IPv6 brackets; Squid's dstdomain wants a name, which the runner URL always is.
  if (!/^[a-z0-9.-]+$/i.test(forge.hostname)) return { ok: false, message: `The forge host cannot be allowlisted: ${forge.hostname}` };
  return {
    ok: true,
    plan: {
      caps: sandboxCapsResolve(choice.caps),
      hardening: sandboxHardeningResolve(choice.hardening),
      allowlist: allowlist.hosts,
      grants: repoGrants.grants,
      forgeUrl,
      forgeHost: forge.hostname,
      forgePort: Number(forge.port || (forge.protocol === 'https:' ? 443 : 80)),
    },
  };
}

/** The plan's squid.conf. */
export const sandboxPlanSquidConfig = (plan: SandboxPlan): string =>
  sandboxSquidConfig({
    allowlist: plan.allowlist,
    forgeHost: plan.forgeHost,
    forgePort: plan.forgePort,
    ...(plan.grants.length > 0 ? { repos: plan.grants } : {}),
  });

/**
 * A hash of everything a start would write and run for this plan: squid.conf, each runner's `config.yaml`, and the
 * container specs. The supervisor records it once a sandbox is fully up. Containers can outlive the app that started
 * them (start mode `always`, a force-quit), so a later start compares this hash before it leaves a running sandbox
 * alone: a lowered time cap or a removed host is never silently ignored. It is taken from the rendered output rather
 * than the settings, so an update that changes what the sandbox is made of counts too. No secret goes into it: each
 * start mints new ones, and they are not a setting.
 */
export function sandboxFingerprint(
  plan: SandboxPlan,
  at: { runnerRoot: string; runnerImage: string; executorImage: string; proxyImage: string; caCertPath?: string },
): string {
  const { caps, hardening, grants } = plan;
  const parts = [
    sandboxPlanSquidConfig(plan),
    sandboxRunnerConfig(caps, SANDBOX_RUNNER_LABELS, undefined, hardening),
    ...grants.map((g) => sandboxRunnerConfig(caps, sandboxRepoRunnerLabels(), { id: g.id, user: g.user, secret: '' }, hardening)),
    sandboxProxySpec({ image: at.proxyImage, runnerRoot: at.runnerRoot, withPasswd: grants.length > 0 }),
    sandboxExecutorSpec({ image: at.executorImage, runnerRoot: at.runnerRoot, caps, hardening }),
    runnerRunSpec({
      image: at.runnerImage,
      root: at.runnerRoot,
      forgeUrl: plan.forgeUrl,
      sandboxed: true,
      ...(at.caCertPath ? { trust: { caCertPath: at.caCertPath } } : {}),
    }),
  ];
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}
