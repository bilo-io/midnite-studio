// @vitest-environment jsdom
// vitest/jsdom: DOM text, roles and clicks — no browser capability needed.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RunnerHardeningSection, runnerHardeningParse } from './runner-hardening-views';

afterEach(cleanup);

describe('runnerHardeningParse', () => {
  it('leaves empty fields out, so they stay off', () => {
    expect(runnerHardeningParse({})).toEqual({ ok: true, value: {} });
    expect(runnerHardeningParse({ jobUid: ' 1001 ', workspaceTmpfsMb: '' })).toEqual({ ok: true, value: { jobUid: 1001 } });
  });
  it('names the field and its bounds when a value is out of range or not whole', () => {
    expect(runnerHardeningParse({ jobUid: '0' })).toEqual({ ok: false, message: 'Run jobs as user id is a whole number of uid, 1 to 65534.' });
    expect(runnerHardeningParse({ workspaceTmpfsMb: '100' })).toMatchObject({ ok: false, message: expect.stringContaining('512 to 65536') });
    expect(runnerHardeningParse({ workspaceTmpfsMb: '1.5' })).toMatchObject({ ok: false });
  });
});

describe('RunnerHardeningSection', () => {
  it('shows the stored settings, says read-only is not offered, and saves the edited ones', () => {
    const onSave = vi.fn();
    render(<RunnerHardeningSection hardening={{ jobUid: 1001 }} onSave={onSave} />);
    expect((screen.getByLabelText('Run jobs as user id') as HTMLInputElement).value).toBe('1001');
    expect(screen.getByTestId('git-settings-runner-hardening').textContent).toContain('A read-only root filesystem is not offered');
    fireEvent.change(screen.getByLabelText('Workspace in memory (tmpfs)'), { target: { value: '4096' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save hardening' }));
    expect(onSave).toHaveBeenCalledWith({ jobUid: 1001, workspaceTmpfsMb: 4096 });
  });
  it('clearing a field turns it off', () => {
    const onSave = vi.fn();
    render(<RunnerHardeningSection hardening={{ jobUid: 1001 }} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText('Run jobs as user id'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save hardening' }));
    expect(onSave).toHaveBeenCalledWith({});
  });
  it('refuses a bad value with the reason and saves nothing', () => {
    const onSave = vi.fn();
    render(<RunnerHardeningSection hardening={undefined} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText('Run jobs as user id'), { target: { value: '70000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save hardening' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('1 to 65534');
  });
});
