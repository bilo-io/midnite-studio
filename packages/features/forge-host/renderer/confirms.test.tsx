// @vitest-environment jsdom
// vitest/jsdom: the confirm's text and buttons — no browser capability needed.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFrameChrome, FrameChromeProvider, useFrameChrome, type FrameDialogs } from '@midnite/studio-frame';

import { confirmRemoveRunner, confirmStopForge, jobCountsFor, runnerJobCounts } from './confirms';

const kit = createFrameChrome();
let dialogs: FrameDialogs;
function Grab() {
  dialogs = useFrameChrome().useDialogs();
  return null;
}
function mount() {
  render(
    <FrameChromeProvider chrome={kit.chrome}>
      <Grab />
      <kit.DialogHost />
    </FrameChromeProvider>,
  );
}
afterEach(cleanup);

describe('job confirms', () => {
  it('stopping the forge mid-job counts the jobs it cancels, and stops only on Confirm', async () => {
    mount();
    const stop = vi.fn();
    act(() => confirmStopForge(dialogs, { openJobs: 2, queuedJobs: 3 }, stop));
    // Only running jobs are cut short; the queue waits in the forge for its next start.
    expect(screen.getByRole('status').textContent).toMatch(/2 CI jobs will be cancelled/);
    expect(screen.getByText('2 running · 3 queued')).toBeTruthy();
    expect(screen.getByText(/Queued jobs wait for the forge/)).toBeTruthy();
    expect(stop).not.toHaveBeenCalled();
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Stop forge' })));
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('stopping an idle forge is a plain confirm with no count', () => {
    mount();
    act(() => confirmStopForge(dialogs, { openJobs: 0, queuedJobs: 0 }, () => undefined));
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('button', { name: 'Stop forge' })).toBeTruthy();
  });

  it('names what it cannot count: no running count, or no queue', () => {
    mount();
    act(() => confirmStopForge(dialogs, {}, () => undefined));
    expect(screen.getByText('Any CI job running on it now is cancelled.')).toBeTruthy();
    cleanup();
    mount();
    act(() => confirmStopForge(dialogs, { openJobs: 1 }, () => undefined));
    expect(screen.getByRole('status').textContent).toMatch(/1 CI job will be cancelled/);
    expect(screen.getByText(/Queued jobs could not be counted/)).toBeTruthy();
  });

  it('reads the counts off the runners row', () => {
    const r = (busy?: boolean) => ({ id: 1, name: 'r', online: true, ...(busy === undefined ? {} : { busy }) });
    expect(jobCountsFor({ state: 'online', count: 2, runners: [r(true), r(false)], queued: 4 })).toEqual({ openJobs: 1, queuedJobs: 4 });
    expect(jobCountsFor({ state: 'online', count: 2, runners: [r(true), r()] })).toEqual({});
    expect(jobCountsFor({ state: 'unregistered' })).toEqual({ openJobs: 0 });
    expect(jobCountsFor({ state: 'stopped' })).toEqual({});
    expect(runnerJobCounts(r(true))).toEqual({ openJobs: 1, queuedJobs: 0 });
    expect(runnerJobCounts(r())).toEqual({});
  });

  it('removing a runner names it and counts its jobs', () => {
    mount();
    const remove = vi.fn();
    act(() => confirmRemoveRunner(dialogs, { name: 'mac-1', openJobs: 1, queuedJobs: 0 }, remove));
    expect(screen.getByRole('dialog', { name: /Remove the runner mac-1/ })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/1 CI job will be cancelled/);
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Remove runner' })));
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
