import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HologramGlobe } from './hologram-globe';
import { GlobeTile } from './globe-tile';

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset['motion'];
});

describe('HologramGlobe & GlobeTile (jsdom Canvas2D fallback)', () => {
  it('mounts cleanly under jsdom without WebGL and falls back to Canvas2D', () => {
    render(<HologramGlobe />);
    const canvas = screen.getByTestId('hologram-globe-canvas');
    expect(canvas).toBeTruthy();
    expect(canvas.parentElement?.getAttribute('data-globe-renderer')).toBe('canvas2d');
  });

  it('opens 4D filter popover, toggles Europe + NATO, and renders removable chips', () => {
    render(<HologramGlobe />);
    fireEvent.click(screen.getByTestId('globe-filter-button'));
    expect(screen.getByTestId('globe-filter-popover')).toBeTruthy();

    fireEvent.click(screen.getByTestId('globe-filter-bloc-nato'));
    fireEvent.click(screen.getByTestId('globe-filter-tab-continents'));
    fireEvent.click(screen.getByTestId('globe-filter-continent-europe'));

    expect(screen.getByTestId('globe-filter-count').textContent).toBe('2');
    expect(screen.getByTestId('globe-active-chips').textContent).toContain('NATO');
    expect(screen.getByTestId('globe-active-chips').textContent).toContain('Europe');
  });

  it('searches Germany, invokes onSelectCountry, and pins country chip', () => {
    const onSelectCountry = vi.fn();
    render(<HologramGlobe onSelectCountry={onSelectCountry} />);
    const input = screen.getByTestId('globe-search-input');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Germany' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onSelectCountry).toHaveBeenCalledTimes(1);
    expect(onSelectCountry.mock.calls[0]?.[0]?.iso2).toBe('DE');
    expect(screen.getByTestId('globe-active-chips').textContent).toContain('Germany');
  });

  it('respects reduced-motion dataset and supports expanded modal Escape dismiss in GlobeTile', () => {
    document.documentElement.dataset['motion'] = 'reduced';
    render(<GlobeTile title="Test Globe" showExpandButton />);
    fireEvent.click(screen.getByTestId('globe-expand-button'));
    expect(screen.getByTestId('globe-expanded-modal')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('globe-expanded-modal')).toBeNull();
  });

  it('closes only the filter popover on first Escape inside expanded modal, then closes modal on second Escape', () => {
    document.documentElement.dataset['motion'] = 'reduced';
    render(<GlobeTile title="Layered Globe" showExpandButton />);
    fireEvent.click(screen.getByTestId('globe-expand-button'));
    expect(screen.getByTestId('globe-expanded-modal')).toBeTruthy();

    fireEvent.click(screen.getByTestId('globe-filter-button'));
    expect(screen.getByTestId('globe-filter-popover')).toBeTruthy();

    // First Escape closes only the filter popover; modal stays open.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('globe-filter-popover')).toBeNull();
    expect(screen.getByTestId('globe-expanded-modal')).toBeTruthy();

    // Second Escape closes the expanded modal.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('globe-expanded-modal')).toBeNull();
  });
});
