import { EVENT_CHANNELS } from '@midnite/studio-shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const windows = vi.hoisted(() => ({ byRole: new Map<string, unknown>(), broadcast: vi.fn() }));
vi.mock('./window-manager', () => ({
  windowForRole: (role: string) => windows.byRole.get(role) ?? null,
  broadcastToAllWindows: windows.broadcast,
}));

import { studioOutputs } from './output-sessions';

const INPUT = { title: 'Update package', group: 'Guardian', cwd: '/Users/someone', repoId: 'guardian' };
const fakeWindow = (over: { focused?: boolean; minimized?: boolean } = {}) => ({
  isFocused: () => over.focused ?? false,
  isMinimized: () => over.minimized ?? false,
  restore: vi.fn(),
  showInactive: vi.fn(),
  moveTop: vi.fn(),
});

beforeEach(() => {
  windows.byRole.clear();
  windows.broadcast.mockClear();
  for (const { session } of studioOutputs.list()) studioOutputs.close(session.id);
});

describe('studioOutputs', () => {
  it('cannot open a tab with no window to show it in', () => {
    expect(studioOutputs.open(INPUT)).toBeNull();
    expect(windows.broadcast).not.toHaveBeenCalled();
  });

  it('tells every window, and leaves the window alone when the user is already in it', () => {
    const main = fakeWindow({ focused: true });
    windows.byRole.set('main', main);
    expect(studioOutputs.open(INPUT)).not.toBeNull();
    expect(windows.broadcast).toHaveBeenCalledWith(EVENT_CHANNELS.terminalOutputOpened, expect.anything());
    expect(main.showInactive).not.toHaveBeenCalled();
  });

  it('raises a popped-out terminal once, without focus, and not again for each line', () => {
    const main = fakeWindow({ focused: true });
    const popout = fakeWindow({ minimized: true });
    windows.byRole.set('main', main).set('terminal', popout);
    const tab = studioOutputs.open(INPUT)!;
    tab.write('one\n');
    tab.end(true);
    expect(popout.restore).toHaveBeenCalledTimes(1);
    expect(popout.showInactive).toHaveBeenCalledTimes(1);
    expect(main.showInactive).not.toHaveBeenCalled();
    expect(windows.broadcast).toHaveBeenCalledTimes(3);
  });
});
