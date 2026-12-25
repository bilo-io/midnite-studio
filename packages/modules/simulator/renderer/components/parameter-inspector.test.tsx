import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InspectorDrawer, InspectorSection, ParameterControl } from './parameter-inspector';

const store = new Map<string, string>();
const memoryStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    store.set(k, v);
  },
  removeItem: (k: string) => {
    store.delete(k);
  },
  clear: () => {
    store.clear();
  },
};

beforeEach(() => {
  Object.defineProperty(window, 'localStorage', { value: memoryStorage, configurable: true });
  window.localStorage.clear();
});

afterEach(cleanup);

describe('ParameterControl', () => {
  it('syncs slider and numeric input values', () => {
    const onChange = vi.fn();
    render(<ParameterControl label="Cohesion" value={1.5} min={0} max={5} step={0.1} onChange={onChange} />);

    fireEvent.change(screen.getByLabelText('Cohesion slider'), { target: { value: '3.2' } });
    expect(onChange).toHaveBeenCalledWith(3.2);

    fireEvent.change(screen.getByLabelText('Cohesion'), { target: { value: '2.4' } });
    expect(onChange).toHaveBeenCalledWith(2.4);
  });

  it('clamps out-of-range numeric input on commit and ignores invalid input', () => {
    const onChange = vi.fn();
    render(<ParameterControl label="Radius" value={5} min={1} max={20} step={0.5} unit="m" onChange={onChange} />);

    const input = screen.getByLabelText('Radius') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '99' } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenLastCalledWith(20);

    fireEvent.change(input, { target: { value: '-5' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith(1);

    onChange.mockClear();
    fireEvent.change(input, { target: { value: '' } });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('resets to default when Reset button is clicked and disables when already at default', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <ParameterControl label="Alignment" value={1} defaultValue={1} min={0} max={5} step={0.1} onChange={onChange} />,
    );
    const reset = screen.getByRole('button', { name: 'Reset Alignment' }) as HTMLButtonElement;
    expect(reset.disabled).toBe(true);

    rerender(
      <ParameterControl label="Alignment" value={3.5} defaultValue={1} min={0} max={5} step={0.1} onChange={onChange} />,
    );
    expect(reset.disabled).toBe(false);
    fireEvent.click(reset);
    expect(onChange).toHaveBeenCalledWith(1);
  });
});

describe('InspectorSection', () => {
  it('toggles visibility of children and remembers state', () => {
    const { unmount } = render(
      <InspectorSection title="Physics" storageKey="test-physics">
        <div>gravity control</div>
      </InspectorSection>,
    );
    expect(screen.getByText('gravity control')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Physics' }));
    expect(screen.queryByText('gravity control')).toBeNull();
    unmount();

    render(
      <InspectorSection title="Physics" storageKey="test-physics">
        <div>gravity control</div>
      </InspectorSection>,
    );
    expect(screen.queryByText('gravity control')).toBeNull();
  });
});

describe('InspectorDrawer', () => {
  it('collapses and re-opens while persisting state in localStorage', () => {
    const { unmount } = render(
      <InspectorDrawer label="World settings" storageKey="test-worlds">
        <div>panel body</div>
      </InspectorDrawer>,
    );
    expect(screen.getByText('panel body')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse World settings' }));
    expect(screen.queryByText('panel body')).toBeNull();
    unmount();

    render(
      <InspectorDrawer label="World settings" storageKey="test-worlds">
        <div>panel body</div>
      </InspectorDrawer>,
    );
    expect(screen.queryByText('panel body')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open World settings' }));
    expect(screen.getByText('panel body')).toBeDefined();
  });
});
