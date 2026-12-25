import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TELEMETRY_LOG_MAX, telemetryTable, useTelemetryLog } from './use-telemetry-log';

type Props = { run: string; tick: number; stats: Record<string, number> };
const START: Props = { run: 'predprey', tick: 0, stats: { prey: 40, predators: 5, tick: 0, droppedTicks: 0 } };
const mount = () => renderHook(({ run, tick, stats }: Props) => useTelemetryLog(run, tick, stats), { initialProps: START });

describe('useTelemetryLog', () => {
  it('records one row per reported tick, without the frame bookkeeping stats', () => {
    const { result, rerender } = mount();
    rerender({ run: 'predprey', tick: 6, stats: { prey: 44, predators: 5, tick: 6, droppedTicks: 2 } });
    expect(result.current()).toEqual({ columns: ['tick', 'prey', 'predators'], rows: [[0, 40, 5], [6, 44, 5]] });
  });

  it('starts over after a reset or a change of run', () => {
    const { result, rerender } = mount();
    rerender({ run: 'predprey', tick: 60, stats: { prey: 9, predators: 1 } });
    rerender({ run: 'predprey', tick: 0, stats: { prey: 40, predators: 5 } });
    expect(result.current().rows).toEqual([[0, 40, 5]]);
    rerender({ run: 'boids', tick: 3, stats: { speed: 1.5 } });
    expect(result.current()).toEqual({ columns: ['tick', 'speed'], rows: [[3, 1.5]] });
  });

  it('thins a long run instead of losing its start', () => {
    const { result, rerender } = mount();
    for (let tick = 1; tick <= TELEMETRY_LOG_MAX * 3; tick += 1) rerender({ run: 'predprey', tick, stats: { prey: tick } });
    const { rows } = result.current();
    expect(rows.length).toBeLessThanOrEqual(TELEMETRY_LOG_MAX);
    expect(rows[0]![0]).toBe(0);
    expect(rows.at(-1)![0]).toBeGreaterThan(TELEMETRY_LOG_MAX * 2.9);
  });

  it('turns a value that is not finite into null', () => {
    expect(telemetryTable([{ tick: 1, stats: { energy: Number.NaN } }]).rows).toEqual([[1, null]]);
  });
});
