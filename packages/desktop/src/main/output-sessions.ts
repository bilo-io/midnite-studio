import { createOutputSessions } from '@midnite/studio-feature-terminal/main';
import { EVENT_CHANNELS } from '@midnite/studio-shared';

import { broadcastToAllWindows, windowForRole } from './window-manager';

/**
 * Studio's read-only output tabs (Guardian's live action runs). Every window hears them, since the terminal may be
 * docked in the main window or popped out; the one that holds the panel is raised when a tab opens, without taking
 * the keyboard from the window the user acted in.
 */
export const studioOutputs = createOutputSessions({
  emit: (channel, payload) => {
    const holder = windowForRole('terminal') ?? windowForRole('main');
    if (!holder) return false;
    broadcastToAllWindows(channel, payload);
    if (channel === EVENT_CHANNELS.terminalOutputOpened && !holder.isFocused()) {
      if (holder.isMinimized()) holder.restore();
      holder.showInactive();
      holder.moveTop();
    }
    return true;
  },
});
