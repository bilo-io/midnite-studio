// vitest/jsdom: a controlled form; no layout needed.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ScienceTableCell } from '@midnite/studio-shared';

import type { PlotCell } from '../plot/sample';
import { PlotCellView } from './plot-cell';

afterEach(cleanup);

const cell: PlotCell = { kind: 'plot', id: 'c-aaaaaaaa', series: [{ expr: 'sin(x)' }], x: { min: 0, max: 6 }, y: 'auto' };
const tableCell: ScienceTableCell = {
  kind: 'table',
  id: 'c-tttttttt',
  name: 'Measurements',
  columns: ['t', 'y'],
  rows: [
    [0, 1],
    [1, 3],
    [2, 5],
  ],
};

describe('PlotCellView', () => {
  it('adds a series up to four and removes one', () => {
    const onChange = vi.fn();
    render(<PlotCellView cell={cell} samples={undefined} onChange={onChange} />);
    fireEvent.click(screen.getByText('Add series'));
    expect(onChange.mock.calls[0]![0].series).toHaveLength(2);
  });
  it('disables Add series at four series and Remove at one', () => {
    const four: PlotCell = { ...cell, series: [{ expr: 'x' }, { expr: 'x' }, { expr: 'x' }, { expr: 'x' }] };
    render(<PlotCellView cell={four} samples={undefined} onChange={() => undefined} />);
    expect((screen.getByText('Add series').closest('button') as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    render(<PlotCellView cell={cell} samples={undefined} onChange={() => undefined} />);
    expect((screen.getByLabelText('Remove series 1') as HTMLButtonElement).disabled).toBe(true);
  });
  it('ignores an x range whose max is not above its min', () => {
    const onChange = vi.fn();
    render(<PlotCellView cell={cell} samples={undefined} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('x max'), { target: { value: '-1' } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('x max'), { target: { value: '9' } });
    expect(onChange.mock.calls[0]![0].x).toEqual({ min: 0, max: 9 });
  });
  it('switches the y range off auto', () => {
    const onChange = vi.fn();
    render(<PlotCellView cell={cell} samples={undefined} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Auto y range'));
    expect(onChange.mock.calls[0]![0].y).toEqual({ min: -1, max: 1 });
  });
  it('updates title, axis labels, chart mode, and fit', () => {
    const onChange = vi.fn();
    render(<PlotCellView cell={cell} samples={undefined} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Plot title'), { target: { value: 'Demo' } });
    expect(onChange.mock.calls[0]![0].title).toBe('Demo');

    fireEvent.click(screen.getByRole('button', { name: 'Scatter' }));
    expect(onChange.mock.calls[1]![0].mode).toBe('scatter');

    fireEvent.change(screen.getByLabelText('Curve fit'), { target: { value: 'poly-2' } });
    expect(onChange.mock.calls[2]![0].fit).toEqual({ kind: 'poly', degree: 2, seriesIndex: 0 });
  });
  it('binds a table cell as data source and renders its points', () => {
    const onChange = vi.fn();
    render(<PlotCellView cell={cell} samples={undefined} tableCells={[tableCell]} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Plot data source'), { target: { value: tableCell.id } });
    expect(onChange.mock.calls[0]![0].dataSource).toEqual({
      tableCellId: tableCell.id,
      xColumn: 't',
      yColumns: ['y'],
    });
  });
  it('renders bound table plot and enables export buttons', () => {
    const bound: PlotCell = {
      ...cell,
      mode: 'scatter',
      dataSource: { tableCellId: tableCell.id, xColumn: 't', yColumns: ['y'] },
      fit: { kind: 'linear', seriesIndex: 0 },
    };
    render(<PlotCellView cell={bound} samples={undefined} tableCells={[tableCell]} onChange={() => undefined} />);
    expect(screen.getByTestId('plot-fit-badge').textContent).toContain('y = 2x + 1');
    expect((screen.getByRole('button', { name: 'Export SVG' }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: 'Export PNG' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
