import { describe, expect, it } from 'vitest';

import type { ForgejoStatus } from './container/forgejo-supervisor';
import { forgejoRunnerFollower } from './forgejo-host';

const at = (state: ForgejoStatus['state'], owned: boolean): ForgejoStatus => ({
  state,
  owned,
  runtime: null,
  url: null,
  image: 'i',
  version: '15.0.12',
  port: 3939,
  message: null,
  updatedAt: 0,
});

describe('forgejoRunnerFollower', () => {
  it('follows a forge this app starts and stops', () => {
    const seen: string[] = [];
    const follow = forgejoRunnerFollower((s) => seen.push(s.state));
    follow(at('starting', false));
    follow(at('running', true));
    follow(at('stopping', true));
    follow(at('stopped', false));
    expect(seen).toEqual(['running', 'stopping', 'stopped']);
  });

  it('ignores an adopted forge and its release', () => {
    const seen: string[] = [];
    const follow = forgejoRunnerFollower((s) => seen.push(s.state));
    follow(at('bootstrapping', false));
    follow(at('running', false));
    follow(at('stopped', false));
    expect(seen).toEqual([]);
  });
});
