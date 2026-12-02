// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import { MAX_SETS_PER_TEMPLATE, useLabStore } from './lab-store';

beforeEach(() => {
  localStorage.clear();
  useLabStore.setState({ values: {}, sets: {} });
});

describe('lab store', () => {
  it('saves the current values as a named set and replaces a set of the same name', () => {
    const s = useLabStore.getState();
    s.setValue('k', 'a', '1');
    s.saveSet('k', ' first ');
    s.setValue('k', 'a', '2');
    s.saveSet('k', 'first');
    expect(useLabStore.getState().sets.k).toEqual([{ name: 'first', values: { a: '2' } }]);
  });

  it('persists sets but never live values', () => {
    const s = useLabStore.getState();
    s.setValue('k', 'secret', 'typed');
    s.saveSet('k', 'saved');
    const stored = JSON.parse(localStorage.getItem('mstudio.prompts.lab') ?? '{}') as { state: Record<string, unknown> };
    expect(Object.keys(stored.state)).toEqual(['sets']);
  });

  it('caps the sets kept per template', () => {
    const s = useLabStore.getState();
    for (let i = 0; i < MAX_SETS_PER_TEMPLATE + 5; i += 1) s.saveSet('k', `set ${i}`);
    expect(useLabStore.getState().sets.k).toHaveLength(MAX_SETS_PER_TEMPLATE);
  });

  it('moves values and sets to a new key on rename, and clears one value', () => {
    const s = useLabStore.getState();
    s.setValue('old', 'a', '1');
    s.setValue('old', 'b', '2');
    s.saveSet('old', 'x');
    s.rekey('old', 'new');
    s.clearValue('new', 'b');
    const state = useLabStore.getState();
    expect(state.values).toEqual({ new: { a: '1' } });
    expect(Object.keys(state.sets)).toEqual(['new']);
  });
});
