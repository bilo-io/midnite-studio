// vitest/jsdom: the sparkline is plain SVG, so DOM queries are enough.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Sparkline } from './sparkline';

afterEach(cleanup);

describe('Sparkline', () => {
  it('renders one polyline per series', () => {
    const { container } = render(
      <Sparkline
        series={[
          { label: 'Prey', color: '#22c55e', values: [1, 4, 2, 8] },
          { label: 'Predators', color: '#ef4444', values: [1, 1, 2, 3] },
        ]}
      />,
    );
    expect(container.querySelectorAll('polyline')).toHaveLength(2);
  });

  it('draws nothing for an empty series and does not throw', () => {
    const { container } = render(<Sparkline series={[{ label: 'Prey', color: '#22c55e', values: [] }]} />);
    expect(container.querySelectorAll('polyline')).toHaveLength(0);
    expect(() => render(<Sparkline series={[]} />)).not.toThrow();
  });

  it('shares one y-scale, so the smaller series sits lower', () => {
    const { container } = render(
      <Sparkline
        height={100}
        series={[
          { label: 'big', color: '#000', values: [10, 10] },
          { label: 'small', color: '#000', values: [1, 1] },
        ]}
      />,
    );
    const y = (label: string) =>
      Number(container.querySelector(`[data-series="${label}"]`)!.getAttribute('points')!.split(' ')[0]!.split(',')[1]);
    expect(y('small')).toBeGreaterThan(y('big'));
  });

  it('displays min/max readout and invokes onClear when clicked', () => {
    const onClear = vi.fn();
    render(
      <Sparkline
        series={[
          { label: 'Kinetic', color: '#38bdf8', values: [2, 5, 12] },
          { label: 'Potential', color: '#f472b6', values: [-10, -4, -1] },
        ]}
        onClear={onClear}
      />,
    );
    expect(screen.getByTestId('sparkline-minmax').textContent).toBe('min -10 · max 12');
    fireEvent.click(screen.getByRole('button', { name: 'Clear chart history' }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
