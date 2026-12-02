// vitest/jsdom: Phase 145 Theme E. The minimap's click and its debounced redraw; the canvas context is a counting stub (real pixels are a human check).
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LevelMinimap } from './level-minimap';
import { MINIMAP_DEBOUNCE_MS } from './level-minimap-model';
import { blankLevel, stubPointerEvents } from './test-helpers';

let clears = 0;
const original = HTMLCanvasElement.prototype.getContext;

beforeEach(() => {
  stubPointerEvents();
  vi.useFakeTimers();
  clears = 0;
  const ctx = new Proxy({}, { get: (_t, p: string) => (p === 'clearRect' ? () => { clears += 1; } : () => undefined), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
});
afterEach(() => {
  vi.useRealTimers();
  HTMLCanvasElement.prototype.getContext = original;
});

const SIZE = { width: 400, height: 300 };

describe('LevelMinimap', () => {
  it('a click reports the map point under it (E1)', () => {
    const onCentre = vi.fn();
    render(<LevelMinimap level={blankLevel()} terrain={null} isPlan={false} view={{ zoom: 1, x: 0, y: 0 }} size={SIZE} onCentre={onCentre} />);
    const el = screen.getByTestId('level-minimap');
    el.getBoundingClientRect = () => ({ left: 0, top: 0, right: 168, bottom: 112, width: 168, height: 112, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(el, { clientX: 84, clientY: 56, button: 0 });
    // The centre of the minimap is the centre of the 128 x 96 px map.
    expect(onCentre).toHaveBeenCalledTimes(1);
    expect(onCentre.mock.calls[0]![0].x).toBeCloseTo(64);
    expect(onCentre.mock.calls[0]![0].y).toBeCloseTo(48);
  });

  it('redraws once after a burst of view changes (E2)', () => {
    const level = blankLevel();
    const { rerender } = render(<LevelMinimap level={level} terrain={null} isPlan={false} view={{ zoom: 1, x: 0, y: 0 }} size={SIZE} onCentre={() => undefined} />);
    act(() => void vi.advanceTimersByTime(MINIMAP_DEBOUNCE_MS + 1));
    const base = clears;
    for (let i = 1; i <= 10; i += 1) {
      rerender(<LevelMinimap level={level} terrain={null} isPlan={false} view={{ zoom: 1 + i / 10, x: i, y: 0 }} size={SIZE} onCentre={() => undefined} />);
      act(() => void vi.advanceTimersByTime(10));
    }
    expect(clears).toBe(base);
    act(() => void vi.advanceTimersByTime(MINIMAP_DEBOUNCE_MS));
    expect(clears).toBe(base + 1);
    // Settled: nothing keeps redrawing.
    act(() => void vi.advanceTimersByTime(MINIMAP_DEBOUNCE_MS * 5));
    expect(clears).toBe(base + 1);
  });
});
