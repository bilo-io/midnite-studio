import { describe, expect, it } from 'vitest';

import { createMemoryLockoutStore, LOCKOUT_MAX_FAILURES, nextFailure } from './lockout';

const at = (min: number) => new Date(Date.UTC(2026, 11, 12, 12, min));

describe('nextFailure', () => {
  it('locks for 15 minutes on the tenth failure inside the window', () => {
    let row = undefined as ReturnType<typeof nextFailure> | undefined;
    for (let i = 0; i < LOCKOUT_MAX_FAILURES - 1; i += 1) row = nextFailure(row, at(i));
    expect(row!.lockedUntil).toBeNull();
    row = nextFailure(row, at(9));
    expect(row.failures).toBe(10);
    expect(row.lockedUntil).toEqual(at(24));
  });

  it('starts a new window once 15 minutes have passed', () => {
    const first = nextFailure(undefined, at(0));
    const later = nextFailure({ ...first, failures: 9 }, at(15));
    expect(later).toEqual({ failures: 1, windowStartedAt: at(15), lockedUntil: null });
  });
});

describe('memory lockout store', () => {
  it('locks an email (case-insensitively), unlocks after 15 minutes, and clears on success', async () => {
    const store = createMemoryLockoutStore();
    for (let i = 0; i < 10; i += 1) await store.recordFailure(i % 2 ? 'Root@Example.test' : 'root@example.test', at(0));
    expect(await store.isLocked('ROOT@example.test', at(1))).toBe(true);
    expect(await store.isLocked('root@example.test', at(15))).toBe(false);
    await store.clear('root@example.test');
    expect(store.rows.size).toBe(0);
  });
});
