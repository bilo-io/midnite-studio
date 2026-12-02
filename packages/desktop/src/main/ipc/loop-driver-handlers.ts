import { CHANNELS, EVENT_CHANNELS, failure, ok, schemas } from '@midnite/studio-shared';

import type { LoopDriver } from '../loop-driver';
import { handleBare, handleFromSender } from './handle';

/**
 * The loop driver's IPC (Phase 94 Theme C), `mstudio:loops:driver:*`. The
 * renderer arms; main runs. The window that arms a loop becomes its session
 * host: each iteration is asked of that window, and once it is gone the loop
 * is abandoned rather than spawning a pty nobody can see.
 */
export function registerLoopDriverHandlers(driver: LoopDriver): void {
  handleFromSender(
    CHANNELS.loopDriverArm,
    schemas.LoopDriverArmRequest,
    (req, win) => {
      if (!win || win.isDestroyed()) return failure('No window to host the loop’s sessions.');
      const contents = win.webContents;
      const state = driver.arm(req, {
        alive: () => !win.isDestroyed() && !contents.isDestroyed(),
        send: (event) => contents.send(EVENT_CHANNELS.loopDriverIteration, event),
      });
      return ok(state);
    },
    (issue) => failure(issue),
  );

  handleFromSender(
    CHANNELS.loopDriverDisarm,
    schemas.LoopDriverDisarmRequest,
    ({ loopId }) => {
      driver.disarm(loopId);
      return ok();
    },
    (issue) => failure(issue),
  );

  handleBare(CHANNELS.loopDriverState, () => ok({ drivers: driver.states() }));
}
