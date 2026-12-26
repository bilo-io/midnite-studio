import { isFeatureOn, type LoopDriverArm, type LoopDriverIterationEvent, type LoopDriverState } from '@midnite/studio-shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { bridge, useFeatureTogglesStore, useToastStore } from '@midnite/studio-frame';

import { getLoopsHost } from './host';
import { recordLoopStart } from './use-loop-runs';

const DRIVER_STATE_KEY = ['loop-driver-state'] as const;

/**
 * The loop driver as the renderer sees it (Phase 94 Theme C). Main owns the
 * cadence; this window only arms, disarms, and — as the armed loop's session
 * host — starts each iteration main asks for.
 */

/**
 * Mount once at the app root: the session host. Each iteration is a FRESH
 * session through the host's own `startAgent` (never `\r` into a live pty),
 * recorded with `loopRunsStart` exactly as a Start press records one, so the
 * ledger shows one run per iteration and the driver sees it land.
 */
export function useLoopDriverHost(): void {
  useEffect(() => {
    const api = bridge();
    if (!api?.loopDriver) return;
    return api.loopDriver.onIteration((event) => {
      void startIteration(event);
    });
  }, []);
}

/**
 * One iteration main asked for. Dropped while Loops is switched off (main disarms then too, but an
 * event may already be in flight), and dropped when the loop is no longer armed under the same arm
 * token — a Disarm or a re-arm that raced this event must not still start a session.
 */
export async function startIteration(event: LoopDriverIterationEvent): Promise<void> {
  if (!isFeatureOn(useFeatureTogglesStore.getState().disabled, 'loops')) return;
  const api = bridge();
  const states = await api?.loopDriver?.state().catch(() => undefined);
  const current = states?.ok ? states.value.drivers.find((state) => state.loopId === event.loopId) : undefined;
  if (current?.status !== 'armed' || current.armId !== event.armId) return;
  const host = getLoopsHost();
  try {
    const sessionId = await host.startAgent({
      repoId: event.repoId,
      cwd: event.cwd,
      title: event.title,
      prompt: event.prompt,
      agentId: event.agentId,
      command: event.command,
      extraArgs: event.extraArgs,
      loopId: event.loopId,
      ...(event.agentProfileId === undefined ? {} : { agentProfileId: event.agentProfileId }),
      ...(event.loopModel === undefined ? {} : { loopModel: event.loopModel }),
      ...(event.loopEffort === undefined ? {} : { loopEffort: event.loopEffort }),
      // Arming was the confirmation a withheld Return normally collects.
      autoSend: true,
    });
    await recordLoopStart({
      loopId: event.loopId,
      sessionId,
      composedPrompt: event.prompt,
      checkedModifierIds: event.checkedModifierIds,
      ...(event.model === undefined ? {} : { model: event.model }),
      ...(event.verifySuiteId === undefined ? {} : { repoId: event.repoId, verifySuiteId: event.verifySuiteId, cwd: event.cwd }),
    });
  } catch (error) {
    // Unrecorded, the driver abandons the loop after its dispatch timeout; say why now.
    useToastStore.getState().addToast({
      message: `Loop iteration not started: ${error instanceof Error ? error.message : String(error)}`,
      status: 'warning',
    });
  }
}

/** One loop's driver state — `undefined` until it has ever been armed. */
export function useLoopDriverState(loopId: string): LoopDriverState | undefined {
  const client = useQueryClient();
  useEffect(() => {
    const api = bridge();
    if (!api?.loopDriver) return;
    return api.loopDriver.onChanged(() => {
      void client.invalidateQueries({ queryKey: DRIVER_STATE_KEY });
    });
  }, [client]);
  const query = useQuery({
    queryKey: DRIVER_STATE_KEY,
    queryFn: async (): Promise<LoopDriverState[]> => {
      const result = await bridge()?.loopDriver?.state();
      return result?.ok ? result.value.drivers : [];
    },
    initialData: [],
    staleTime: 0,
  });
  return query.data.find((state) => state.loopId === loopId);
}

export async function armLoopDriver(req: LoopDriverArm): Promise<void> {
  const result = await bridge()?.loopDriver?.arm(req);
  if (result && !result.ok) {
    useToastStore.getState().addToast({ message: `Loop not armed: ${'message' in result ? result.message : result.kind}`, status: 'warning' });
  }
}

export async function disarmLoopDriver(loopId: string): Promise<void> {
  await bridge()?.loopDriver?.disarm({ loopId });
}
