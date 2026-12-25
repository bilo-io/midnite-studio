import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FrameChromeProvider } from '@midnite/studio-frame';

import { SIMULATOR_CHROME } from '../compose/simulator-chrome';
import { exportCanvasPng, SimCanvasFrame, Transport, type TransportProps } from './transport';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const base = (over: Partial<TransportProps> = {}): TransportProps => ({
  playing: false,
  onPlay: vi.fn(),
  onPause: vi.fn(),
  onStep: vi.fn(),
  onReset: vi.fn(),
  speed: 1,
  onSpeed: vi.fn(),
  seed: 42,
  onSeed: vi.fn(),
  tick: 12,
  stats: { population: 30 },
  ...over,
});

const wrap = (ui: React.ReactNode) => render(<FrameChromeProvider chrome={SIMULATOR_CHROME}>{ui}</FrameChromeProvider>);

describe('Transport', () => {
  it('disables Step while playing and offers Pause instead of Play', () => {
    wrap(<Transport {...base({ playing: true })} />);
    const step = screen.getByRole('button', { name: 'Step' });
    expect(step.hasAttribute('disabled') || step.getAttribute('aria-disabled') === 'true').toBe(true);
    expect(screen.getByRole('button', { name: 'Pause' })).toBeDefined();
  });

  it('reads out tick and stats, and applies a seed on Enter', () => {
    const p = base();
    wrap(<Transport {...p} />);
    expect(screen.getByText('tick 12 · population 30')).toBeDefined();
    const seed = screen.getByLabelText('Seed');
    fireEvent.change(seed, { target: { value: '99' } });
    fireEvent.keyDown(seed, { key: 'Enter' });
    expect(p.onSeed).toHaveBeenCalledWith(99);
  });

  it('ignores a non-integer seed and clears draft on Escape', () => {
    const p = base();
    wrap(<Transport {...p} />);
    const seed = screen.getByLabelText('Seed') as HTMLInputElement;
    fireEvent.change(seed, { target: { value: 'abc' } });
    fireEvent.keyDown(seed, { key: 'Enter' });
    expect(p.onSeed).not.toHaveBeenCalled();

    fireEvent.change(seed, { target: { value: '777' } });
    fireEvent.keyDown(seed, { key: 'Escape' });
    expect(seed.value).toBe('42');
    expect(p.onSeed).not.toHaveBeenCalled();
  });

  it('renders segmented speed selector (0.25×, 1×, 2×, 4×, 8×) and emits selection', () => {
    const p = base({ speed: 2 });
    wrap(<Transport {...p} />);
    for (const label of ['0.25×', '1×', '2×', '4×', '8×']) {
      expect(screen.getByRole('radio', { name: label })).toBeDefined();
    }
    expect(screen.getByRole('radio', { name: '2×' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: '8×' }));
    expect(p.onSpeed).toHaveBeenCalledWith(8);
  });

  it('randomizes the seed with the dice button and copies the seed', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const p = base({ seed: 12345 });
    wrap(<Transport {...p} />);

    fireEvent.click(screen.getByRole('button', { name: 'New seed' }));
    expect(p.onSeed).toHaveBeenCalledTimes(1);
    const nextSeed = (p.onSeed as ReturnType<typeof vi.fn>).mock.calls[0]![0];
    expect(Number.isInteger(nextSeed)).toBe(true);
    expect(nextSeed).toBeGreaterThanOrEqual(0);
    expect(nextSeed).toBeLessThan(0x100000000);

    fireEvent.click(screen.getByRole('button', { name: 'Copy seed' }));
    expect(writeText).toHaveBeenCalledWith('12345');
  });

  it('triggers onSnapshot when provided or falls back to canvas PNG export', () => {
    const onSnapshot = vi.fn();
    const { rerender } = wrap(<Transport {...base({ onSnapshot })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Snapshot PNG' }));
    expect(onSnapshot).toHaveBeenCalledTimes(1);

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const toDataURL = vi.fn(() => 'data:image/png;base64,AAA');
    rerender(
      <FrameChromeProvider chrome={SIMULATOR_CHROME}>
        <section>
          <Transport {...base({ snapshotName: 'worlds' })} />
          <canvas />
        </section>
      </FrameChromeProvider>,
    );
    const canvas = document.querySelector('canvas')!;
    canvas.toDataURL = toDataURL;
    fireEvent.click(screen.getByRole('button', { name: 'Snapshot PNG' }));
    expect(toDataURL).toHaveBeenCalledWith('image/png');
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(exportCanvasPng(null)).toBe(false);
  });
});

describe('SimCanvasFrame', () => {
  it('Space toggles play, and . steps only while paused', () => {
    const p = { playing: false, onPlay: vi.fn(), onPause: vi.fn(), onStep: vi.fn() };
    const { rerender } = render(<SimCanvasFrame {...p}>x</SimCanvasFrame>);
    const frame = screen.getByLabelText('Simulation canvas');
    fireEvent.keyDown(frame, { key: ' ' });
    expect(p.onPlay).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(frame, { key: '.' });
    expect(p.onStep).toHaveBeenCalledTimes(1);
    rerender(
      <SimCanvasFrame {...p} playing>
        x
      </SimCanvasFrame>,
    );
    fireEvent.keyDown(frame, { key: ' ' });
    expect(p.onPause).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(frame, { key: '.' });
    expect(p.onStep).toHaveBeenCalledTimes(1);
  });
});
