import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ReferenceView } from './reference-view';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ReferenceView', () => {
  it('filters physical constants by search query and category', () => {
    render(<ReferenceView />);
    expect(screen.getByText('Speed of light in vacuum')).toBeTruthy();
    expect(screen.getByText('Boltzmann constant')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Search constants'), { target: { value: 'planck' } });
    expect(screen.getByText('Planck constant')).toBeTruthy();
    expect(screen.getByText('Reduced Planck constant')).toBeTruthy();
    expect(screen.queryByText('Speed of light in vacuum')).toBeNull();

    fireEvent.change(screen.getByLabelText('Search constants'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gravitation' }));
    expect(screen.getByText('Gravitational constant')).toBeTruthy();
    expect(screen.queryByText('Boltzmann constant')).toBeNull();
  });

  it('copies a constant expression to the clipboard and shows Copied feedback', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<ReferenceView />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy Speed of light in vacuum' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('c = 299792458 m / s'));
    expect(await screen.findByText('Copied')).toBeTruthy();
  });

  it('converts units accurately with math.unit and supports swapping', () => {
    render(<ReferenceView />);
    fireEvent.change(screen.getByLabelText('Unit value'), { target: { value: '2.5' } });
    expect(screen.getByTestId('unit-conversion-result').textContent).toBe('2500 m');

    fireEvent.click(screen.getByRole('tab', { name: 'Temperature' }));
    fireEvent.change(screen.getByLabelText('Unit value'), { target: { value: '0' } });
    expect(screen.getByTestId('unit-conversion-result').textContent).toBe('273.15 K');

    fireEvent.click(screen.getByRole('button', { name: 'Swap units' }));
    fireEvent.change(screen.getByLabelText('Unit value'), { target: { value: '273.15' } });
    expect(screen.getByTestId('unit-conversion-result').textContent).toContain('0 degC');
  });

  it('reports an error for non-finite unit converter inputs', () => {
    render(<ReferenceView />);
    fireEvent.change(screen.getByLabelText('Unit value'), { target: { value: 'abc' } });
    expect(screen.getByRole('alert').textContent).toContain('finite number');
  });
});
