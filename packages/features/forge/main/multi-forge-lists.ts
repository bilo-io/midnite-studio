import type { Forge, ForgeCliStatus, ForgeOrigin } from '@midnite/studio-shared';

import type { ForgeAdapter } from './adapter';
import { resolveAdapters } from './repo-forge';

/**
 * Lists across every forge of one repository (Phase 119 Theme F): `origin` on GitHub and a `midnite`
 * remote on the local forge are two forges for one repo, and the PR, run and issue lists show both,
 * each item tagged with the forge it lives on.
 *
 * `forgeHost` narrows the question to one forge. A repository with one forge goes through unchanged,
 * result object and all, so nothing about the single-forge path moves.
 *
 * **A forge that is down does not blank the other.** The local forge's container stopping is a
 * normal day, and the GitHub list should still show; the merged result carries an `error` only when
 * every forge failed (and then the first one's message).
 */
export type ForgeListing<R> = { forge: Forge; origin: ForgeOrigin | null; result: R };

type Listed = { cli: ForgeCliStatus; error: string | null };

export async function listAcrossForges<R extends Listed>(
  repoId: string,
  forgeHost: string | undefined,
  call: (forge: Forge, adapter: ForgeAdapter) => Promise<R>,
): Promise<ForgeListing<R>[] | null> {
  const all = await resolveAdapters(repoId);
  const chosen = forgeHost === undefined ? all : all.filter((e) => e.forge.host.toLowerCase() === forgeHost.toLowerCase());
  if (chosen.length === 0) return null;
  return Promise.all(chosen.map(async (e) => ({ forge: e.forge, origin: e.origin, result: await call(e.forge, e.adapter) })));
}

/** The merged `cli` and `error` of a batch: the first healthy forge's `cli`, an `error` only if all failed. */
export function mergedStatus(batch: readonly ForgeListing<Listed>[]): Listed {
  const healthy = batch.filter((l) => l.result.error === null && l.result.cli.reason === 'ready');
  const lead = healthy[0] ?? batch[0];
  const failed = batch.find((l) => l.result.error !== null);
  return { cli: lead!.result.cli, error: healthy.length > 0 ? null : (failed?.result.error ?? null) };
}

/**
 * One merged listing. With a single forge the lone result is returned untouched; with several, the
 * items are tagged, interleaved newest-first by `at` (or taking turns when `at` is `null`) and cut to `limit`.
 */
export function mergeListings<R extends Listed, I extends { forge?: ForgeOrigin | null }>(
  batch: readonly ForgeListing<R>[],
  items: (result: R) => I[],
  withItems: (base: R, merged: I[], status: Listed) => R,
  at: ((item: I) => string) | null,
  limit: number,
): R {
  const [only] = batch;
  if (batch.length === 1 && only) return only.result;
  const tagged = batch.map((l) => items(l.result).map((item) => (l.origin ? { ...item, forge: l.origin } : item)));
  // With a timestamp the lists interleave newest-first. Without one (a pull request carries none) they
  // take turns, each forge keeping its own order, so the cut to `limit` leaves every forge its share
  // instead of dropping whichever happens to come second.
  const merged: I[] = [];
  if (at === null) {
    for (let i = 0; tagged.some((list) => i < list.length); i++) {
      for (const list of tagged) if (i < list.length) merged.push(list[i] as I);
    }
  } else {
    merged.push(...tagged.flat());
    merged.sort((a, b) => at(b).localeCompare(at(a)));
  }
  const status = mergedStatus(batch);
  const lead = (batch.find((l) => l.result.error === null) ?? batch[0])!.result;
  return withItems(lead, merged.slice(0, limit), status);
}
