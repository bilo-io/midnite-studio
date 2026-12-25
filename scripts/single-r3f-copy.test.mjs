import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * One installed copy of the 3D libraries. pnpm installs a package once per set of peer versions, so two
 * `@babel/core` patches (a peer of Expo, itself a peer of react-three-fiber) gave Simulator its own
 * `@react-three/fiber`. Vite's dev server then paired one copy's `<Canvas>` with the other's hooks, and the 3D
 * editor failed with "R3F: Hooks can only be used within the Canvas component!".
 *
 * If this fails, find the peer that differs (`pnpm why -r @react-three/fiber`) and align it in `pnpm.overrides`.
 */
const lock = readFileSync(fileURLToPath(new URL('../pnpm-lock.yaml', import.meta.url)), 'utf8');
const snapshots = lock.slice(lock.indexOf('\nsnapshots:\n'));

describe('the 3D libraries are installed once', () => {
  it.each(['@react-three/fiber', '@react-three/drei', 'three'])('%s', (name) => {
    const copies = snapshots.split('\n').filter((line) => line.startsWith(`  '${name}@`) || line.startsWith(`  ${name}@`));
    expect(copies).toHaveLength(1);
  });
});
