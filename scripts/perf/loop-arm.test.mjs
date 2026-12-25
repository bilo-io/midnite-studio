import { describe, expect, it } from 'vitest';

import { LoopDriverArmRequestSchema, nextActionWithReason } from '../../packages/shared/src/loop-driver.ts';
import { armRequest, loopStateProblem } from './loop-arm.mjs';

describe('armRequest', () => {
  it.each([0, 9, 21, 22, 23])('is a valid arm request that only waits (armed at %i:40)', (hour) => {
    const now = new Date(2026, 0, 15, hour, 40);
    const req = LoopDriverArmRequestSchema.parse(armRequest(now, '/repo'));
    const config = { loopId: req.loopId, armedAt: now.getTime(), maxIterations: req.maxIterations, stopOn: req.stopOn };
    // The whole of a measurement: now, and every driver tick for the next hour and a half.
    for (let minute = 0; minute <= 90; minute += 1) {
      expect(nextActionWithReason(config, [], req.schedule, now.getTime() + minute * 60_000)).toEqual({
        action: 'wait',
        reason: 'outside-window',
      });
    }
  });
});

describe('loopStateProblem', () => {
  const waiting = { status: 'armed', iterations: 0, reason: 'outside-window' };

  it('accepts the two states the two modes should end in', () => {
    expect(loopStateProblem('armed', [waiting])).toBeNull();
    expect(loopStateProblem('disarmed', [])).toBeNull();
  });

  it('rejects a driver that dispatched, stopped or is missing', () => {
    expect(loopStateProblem('armed', [{ ...waiting, iterations: 1 }])).toContain('0 iterations');
    expect(loopStateProblem('armed', [{ ...waiting, status: 'abandoned' }])).not.toBeNull();
    expect(loopStateProblem('armed', [])).not.toBeNull();
    expect(loopStateProblem('disarmed', [waiting])).toContain('no drivers');
  });
});
