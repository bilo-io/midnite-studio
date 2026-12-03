// @vitest-environment jsdom
// vitest/jsdom: DOM text, roles and clicks — no browser capability needed.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RunnerCapsSection, runnerCapsParse } from './runner-caps-views';

afterEach(cleanup);

describe('runnerCapsParse', () => {
  it('leaves empty fields out, so they keep the defaults', () => {
    expect(runnerCapsParse({})).toEqual({ ok: true, value: {} });
    expect(runnerCapsParse({ cpus: ' 4 ', timeoutMinutes: '1', memoryMb: '' })).toEqual({ ok: true, value: { cpus: 4, timeoutMinutes: 1 } });
  });
  it('names the field and its bounds when a value is out of range or not whole', () => {
    expect(runnerCapsParse({ cpus: '0' })).toEqual({ ok: false, message: 'CPU cores per job is a whole number of cores, 1 to 16.' });
    expect(runnerCapsParse({ timeoutMinutes: '1.5' })).toMatchObject({ ok: false, message: expect.stringContaining('1 to 360') });
    expect(runnerCapsParse({ memoryMb: 'lots' })).toMatchObject({ ok: false, message: expect.stringContaining('512 to 65536') });
  });
});

describe('RunnerCapsSection', () => {
  it('shows the stored caps and saves the edited ones', () => {
    const onSave = vi.fn();
    render(<RunnerCapsSection caps={{ cpus: 4 }} onSave={onSave} />);
    expect((screen.getByLabelText('CPU cores per job') as HTMLInputElement).value).toBe('4');
    fireEvent.change(screen.getByLabelText('Time limit per job'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save caps' }));
    expect(onSave).toHaveBeenCalledWith({ cpus: 4, timeoutMinutes: 1 });
  });
  it('refuses a bad value with the reason and saves nothing', () => {
    const onSave = vi.fn();
    render(<RunnerCapsSection caps={undefined} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText('Jobs at once'), { target: { value: '99' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save caps' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('1 to 8');
  });
});
