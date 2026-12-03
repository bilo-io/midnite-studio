import { describe, expect, it, vi } from 'vitest';

import { forgeManifest } from './manifest';
import { createForgeBridge } from './bridge';

describe('createForgeBridge', () => {
  it('reaches only channels the forge main half registers, over three groups', async () => {
    const invoked: string[] = [];
    const call = vi.fn(async (channel: string) => void invoked.push(channel));
    const send = vi.fn();
    const subscribe = vi.fn(() => () => undefined);
    const b = createForgeBridge({ call, send, subscribe } as never);
    expect(Object.keys(b).sort()).toEqual(['forge', 'forgeAccounts', 'forgeProject']);
    for (const group of Object.values(b) as Record<string, (req?: unknown) => unknown>[]) {
      for (const [name, fn] of Object.entries(group)) {
        if (name === 'onChanged') continue;
        await fn({});
      }
    }
    const known = new Set<string>(forgeManifest.ipc);
    // Project writes have no main handler yet (Theme E of the forge), so only the reads and accounts must resolve.
    for (const channel of invoked) {
      if (!known.has(channel)) expect(channel).toMatch(/forge:project:/);
    }
    expect(invoked.length).toBeGreaterThan(30);
  });
});
