import { describe, expect, it, vi } from 'vitest';

import { forgeQuitWithin, mountStudioForgejoHost, studioForgeMounted } from './forge-lifecycle-wiring';

const lifecycle = (quit: () => Promise<void>) => ({ quit });

describe('forgeQuitWithin', () => {
  it('resolves when the quit does', async () => {
    const quit = vi.fn(async () => undefined);
    await forgeQuitWithin(lifecycle(quit), 1_000);
    expect(quit).toHaveBeenCalledOnce();
  });

  it('resolves on a rejected quit', async () => {
    await expect(forgeQuitWithin(lifecycle(async () => Promise.reject(new Error('x'))), 1_000)).resolves.toBeUndefined();
  });

  it('lets go after the budget when the quit hangs', async () => {
    vi.useFakeTimers();
    try {
      const done = forgeQuitWithin(lifecycle(() => new Promise<void>(() => undefined)), 500);
      vi.advanceTimersByTime(500);
      await expect(done).resolves.toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('mountStudioForgejoHost', () => {
  it('marks nothing mounted before the forge is composed', () => {
    expect(mountStudioForgejoHost()).toBeNull();
    expect(studioForgeMounted()).toBe(false);
  });
});
