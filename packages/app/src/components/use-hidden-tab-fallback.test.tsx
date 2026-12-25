import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useScienceUi } from '../features/science/science-ui-store';
import { useUiStore } from '../store/ui-store';
import { useHiddenTabFallback } from './use-hidden-tab-fallback';

beforeEach(() => {
  useUiStore.setState({ navVisibility: {}, mediaTab: 'image' });
  useScienceUi.setState({ section: 'simulator', scienceView: 'notebooks', tab: 'notebooks' });
});
afterEach(cleanup);

const hide = (view: Parameters<ReturnType<typeof useUiStore.getState>['setNavItemVisible']>[0], tab: string) =>
  act(() => useUiStore.getState().setNavItemVisible(view, tab, false));

describe('useHiddenTabFallback', () => {
  it('moves off a tab whose row was switched off, to the first one still shown', () => {
    renderHook(() => useHiddenTabFallback());
    hide('media', 'image');
    expect(useUiStore.getState().mediaTab).toBe('library');
  });

  it('leaves a link to a hidden tab alone', () => {
    useUiStore.setState({ navVisibility: { 'media/audio': false } });
    renderHook(() => useHiddenTabFallback());
    act(() => useUiStore.getState().openMedia('audio'));
    expect(useUiStore.getState().mediaTab).toBe('audio');
  });

  it('leaves tabs with no rail row, and views hidden whole', () => {
    useUiStore.setState({ mediaTab: 'map', navVisibility: { media: false } });
    renderHook(() => useHiddenTabFallback());
    expect(useUiStore.getState().mediaTab).toBe('map');
  });

  it('fixes the Science tab without leaving the Simulator section', () => {
    renderHook(() => useHiddenTabFallback());
    hide('science', 'notebooks');
    expect(useScienceUi.getState()).toMatchObject({ section: 'simulator', scienceView: 'templates' });
  });
});
