import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ComputeResult } from './compute-cell';

afterEach(cleanup);

describe('ComputeResult', () => {
  it('shows the KaTeX and the value of a good result', () => {
    const { container } = render(<ComputeResult result={{ ok: true, text: '9', tex: 'a ^{2}' }} pending={false} />);
    expect(container.querySelector('.katex')).not.toBeNull();
    expect(screen.getByText('9')).toBeTruthy();
  });
  it('shows Line N: message for a failure', () => {
    render(<ComputeResult result={{ ok: false, line: 2, message: 'Undefined symbol y' }} pending={false} />);
    expect(screen.getByRole('alert').textContent).toBe('Line 2: Undefined symbol y');
  });
  it('shows Computing only while pending and without a result', () => {
    const { rerender } = render(<ComputeResult result={undefined} pending={false} />);
    expect(screen.queryByText('Computing…')).toBeNull();
    rerender(<ComputeResult result={undefined} pending />);
    expect(screen.getByText('Computing…')).toBeTruthy();
  });
  it('renders multi-line output with All lines / Last line toggle and highlights clashes', () => {
    const { container } = render(
      <ComputeResult
        pending={false}
        result={{
          ok: true,
          text: '6',
          lines: [
            { line: 1, source: 'a = 2', ok: true, text: '2', tex: 'a=2', assignedName: 'a' },
            { line: 2, source: 'a = 6', ok: true, text: '6', tex: 'a=6', assignedName: 'a', warning: 'Redefines "a" earlier in this cell' },
          ],
        }}
      />,
    );
    expect(container.querySelector('[data-line-number="1"]')).not.toBeNull();
    expect(container.querySelector('[data-line-number="2"]')?.getAttribute('data-line-status')).toBe('warning');
    expect(screen.getByText(/Redefines "a"/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Last line' }));
    expect(container.querySelector('[data-line-number="1"]')).toBeNull();
    expect(container.querySelector('[data-line-number="2"]')).not.toBeNull();
  });
  it('highlights failing line number in multi-line output', () => {
    const { container } = render(
      <ComputeResult
        pending={false}
        result={{
          ok: false,
          line: 2,
          message: 'Undefined symbol nope',
          lines: [
            { line: 1, source: 'a = 1', ok: true, text: '1' },
            { line: 2, source: 'nope', ok: false, message: 'Undefined symbol nope' },
          ],
        }}
      />,
    );
    const errRow = container.querySelector('[data-line-number="2"]');
    expect(errRow?.getAttribute('data-line-status')).toBe('error');
    expect(screen.getByRole('alert').textContent).toContain('Line 2:');
  });
});
