import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ScienceTableCell } from '@midnite/studio-shared';

import { evaluateNotebook } from '../compute/evaluate';
import { TableCellView } from './table-cell';

const baseTable: ScienceTableCell = {
  kind: 'table',
  id: 'c-tttttttt',
  name: 'Readings',
  varName: 'data',
  columns: ['t', 'temp'],
  rows: [
    [0, 10],
    [1, 20],
    [2, 30],
  ],
};

const importTable = vi.fn();

beforeEach(() => {
  importTable.mockReset();
  window.midniteStudio = { science: { importTable } } as unknown as typeof window.midniteStudio;
});

afterEach(() => {
  cleanup();
  window.midniteStudio = undefined;
});

describe('TableCellView', () => {
  it('renders summary stats for numeric columns', () => {
    render(<TableCellView cell={baseTable} onChange={() => undefined} />);
    expect(screen.getByTestId('table-stat-1').textContent).toContain('n=3');
    expect(screen.getByTestId('table-stat-1').textContent).toContain('mean=20');
    expect(screen.getByTestId('table-stat-1').textContent).toContain('median=20');
    expect(screen.getByTestId('table-stat-1').textContent).toContain('std=10');
    expect(screen.getByTestId('table-stat-1').textContent).toContain('min=10');
    expect(screen.getByTestId('table-stat-1').textContent).toContain('max=30');
  });

  it('supports inline editing with Enter, Tab, and Escape', () => {
    const onChange = vi.fn();
    render(<TableCellView cell={baseTable} onChange={onChange} />);

    fireEvent.click(screen.getByLabelText('Row 1 Column 2'));
    const input = screen.getByLabelText('Row 1 Column 2');
    fireEvent.change(input, { target: { value: '15' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith({
      ...baseTable,
      rows: [
        [0, 15],
        [1, 20],
        [2, 30],
      ],
    });

    const nextInput = screen.getByLabelText('Row 2 Column 2');
    fireEvent.change(nextInput, { target: { value: '999' } });
    fireEvent.keyDown(nextInput, { key: 'Escape' });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('adds rows and columns', () => {
    const onChange = vi.fn();
    render(<TableCellView cell={baseTable} onChange={onChange} />);

    fireEvent.click(screen.getByText('Add row'));
    expect(onChange).toHaveBeenLastCalledWith({
      ...baseTable,
      rows: [...baseTable.rows, [null, null]],
    });

    fireEvent.click(screen.getByText('Add column'));
    expect(onChange).toHaveBeenLastCalledWith({
      ...baseTable,
      columns: ['t', 'temp', 'col_3'],
      rows: baseTable.rows.map((r) => [...r, null]),
    });
  });

  it('imports CSV through the bridge and shows errors when refused', async () => {
    importTable.mockResolvedValueOnce({ ok: true, value: { name: 'run.csv', format: 'csv', text: 'x,y\n1,2\n3,4\n' } });
    const onChange = vi.fn();
    render(<TableCellView cell={{ ...baseTable, name: 'Table' }} onChange={onChange} />);

    fireEvent.click(screen.getByText('Import CSV/JSON…'));
    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith({
        ...baseTable,
        name: 'run',
        columns: ['x', 'y'],
        rows: [
          [1, 2],
          [3, 4],
        ],
        sourceFile: 'run.csv',
      }),
    );

    importTable.mockResolvedValueOnce({ ok: false, kind: 'error', message: 'Larger than 5 MB' });
    fireEvent.click(screen.getByText('Import CSV/JSON…'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Larger than 5 MB'));
  });

  it('paginates when there are more than 50 rows', () => {
    const manyRows = Array.from({ length: 65 }, (_, i) => [i, i * 2]);
    render(<TableCellView cell={{ ...baseTable, rows: manyRows }} onChange={() => undefined} />);
    expect(screen.getByTestId('table-pagination').textContent).toContain('Showing 1–50 of 65 rows');
    fireEvent.click(screen.getByLabelText('Next page'));
    expect(screen.getByTestId('table-pagination').textContent).toContain('Showing 51–65 of 65 rows');
  });

  it('binds cleanly into compute scope', () => {
    const results = evaluateNotebook([baseTable, { kind: 'compute', id: 'c-cccccccc', source: 'mean(data.temp)' }]);
    expect(results['c-cccccccc']).toMatchObject({ ok: true, text: '20' });
  });
});
