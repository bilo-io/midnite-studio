import type { LoopDriverState, LoopStopOn } from '@midnite/studio-shared';

import { IconSelect } from './loops-chrome';

const STOP_ON_OPTIONS: { id: LoopStopOn; label: string }[] = [
  { id: 'never', label: 'Never' },
  { id: 'pass', label: 'Check passes (until green)' },
  { id: 'fail', label: 'Check fails' },
];

/** Why an armed loop waits or a finished one stopped, in words. */
const REASONS: Record<string, string> = {
  started: 'Iteration started.',
  running: 'Waiting for the current iteration to end.',
  checking: 'Waiting for the Check.',
  'outside-window': 'Outside the schedule — waiting.',
  cadence: 'Waiting for the next pass.',
  'max-iterations': 'Stopped: reached the iteration limit.',
  passed: 'Stopped: the Check passed.',
  failed: 'Stopped: the Check failed.',
  'failure-streak': 'Stopped: three failed Checks in a row.',
  'no-session-host': 'Abandoned: the window that armed it is gone.',
  'host-did-not-start': 'Abandoned: the iteration never started.',
  disarmed: 'Disarmed.',
};

/** The driver's state as one line, pure. */
export function loopDriverSummary(state: LoopDriverState | undefined): string {
  if (!state) return 'Not armed. Start runs one session the agent paces itself.';
  const count = `${state.iterations}${state.maxIterations > 0 ? `/${state.maxIterations}` : ''} iteration${state.iterations === 1 ? '' : 's'}`;
  const why = state.reason ? (REASONS[state.reason] ?? state.reason) : '';
  return state.status === 'armed' ? `Armed · ${count}. ${why}`.trim() : `${count}. ${why}`.trim();
}

/**
 * The Drive section (Phase 94 Theme C): arm the loop so main runs it — each
 * iteration a fresh session, inside the schedule, until a limit is hit. Off
 * until armed; an unarmed loop's Start is exactly what it always was.
 */
export function LoopDriverControls({
  state,
  maxIterations,
  stopOn,
  canArm,
  onMaxIterations,
  onStopOn,
  onArm,
  onDisarm,
}: {
  state: LoopDriverState | undefined;
  maxIterations: number;
  stopOn: LoopStopOn;
  canArm: boolean;
  onMaxIterations: (max: number) => void;
  onStopOn: (stopOn: LoopStopOn) => void;
  onArm: () => void;
  onDisarm: () => void;
}) {
  const armed = state?.status === 'armed';
  return (
    <div className="flex flex-col gap-1.5 text-xs" data-testid="loop-driver">
      <label className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">Max iterations</span>
        <input
          type="number"
          min={0}
          aria-label="Max iterations"
          className="w-16 rounded border border-border bg-transparent px-1 py-0.5 text-right"
          value={maxIterations}
          disabled={armed}
          onChange={(event) => onMaxIterations(Number(event.target.value) || 0)}
        />
      </label>
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">Stop when</span>
        <IconSelect
          ariaLabel="Stop when"
          menuInPortal
          isDisabled={armed}
          options={STOP_ON_OPTIONS}
          value={stopOn}
          onChange={(id) => onStopOn(id as LoopStopOn)}
        />
      </div>
      <p className="text-[10px] text-muted-foreground" data-testid="loop-driver-summary">
        {loopDriverSummary(state)}
      </p>
      <button
        type="button"
        className="self-start rounded border border-border px-2 py-0.5 hover:bg-muted disabled:opacity-50"
        disabled={!armed && !canArm}
        onClick={armed ? onDisarm : onArm}
      >
        {armed ? 'Disarm' : 'Arm'}
      </button>
      <p className="text-[10px] text-muted-foreground">
        Armed, the app starts each iteration itself — a fresh session, inside the schedule — and a
        failed Check is fed back into the next prompt. The next iteration waits until the current
        session ends, so close or sleep it in the terminal list when a pass is done; an agent quitting
        leaves its shell open. Max 0 is unbounded;
        three failed Checks in a row always stop it.
      </p>
    </div>
  );
}
