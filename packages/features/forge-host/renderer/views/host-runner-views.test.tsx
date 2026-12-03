// @vitest-environment jsdom
// vitest/jsdom: DOM text, roles and clicks over a fake bridge — no browser capability needed.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';
import type { ForgeHostBridge, ForgeHostHostRunnerStatus, ForgeHostStatus } from '@midnite/studio-shared';

import { ForgeHostDashboard } from './dashboard-view';
import { HostRunnerTrustSection, hostRunnerTrustParse } from './host-runner-views';

const kit = createFrameChrome();

function renderWith(bridge: Partial<ForgeHostBridge>, ui: ReactElement) {
  (window as unknown as { midniteStudio?: unknown }).midniteStudio = { forgeHost: bridge };
  return render(
    <FrameChromeProvider chrome={kit.chrome}>
      {ui}
      <kit.DialogHost />
    </FrameChromeProvider>,
  );
}

afterEach(() => {
  cleanup();
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
});

const host: ForgeHostHostRunnerStatus = {
  installed: false,
  trustedRepos: ['bilo/midnite-studio'],
  guarantees: [
    { id: 'separate-account', status: 'enforced', note: 'jobs run as midnite-ci' },
    { id: 'egress', status: 'does-not-hold', note: 'no proxy and no allowlist' },
  ],
  findings: [
    { id: 'account', ok: true, message: 'midnite-ci exists (uid 402).' },
    { id: 'owner-home', ok: false, message: 'Your home folder is open to other accounts (mode 755): run chmod o-rwx "$HOME".' },
  ],
  refusals: [{ repo: 'bilo/midnite-studio', runId: 10, job: 'gate-native', reason: 'fork-pr', message: 'fork', at: '2026-12-03T10:00:00Z' }],
  recent: [{ ticket: 't1', result: 'done', exitCode: 0, seconds: 600, finishedAt: '2026-12-03T10:00:00Z' }],
};

const status = (hostRunner?: ForgeHostHostRunnerStatus): ForgeHostStatus => ({
  runtime: { state: 'not-set-up', theme: 'B' },
  forge: { state: 'not-set-up', theme: 'B' },
  runners: { state: 'not-set-up', theme: 'D' },
  mirrors: { selected: 0, ok: 0, degraded: 0, failed: 0, pending: 0, lastRunAt: null, interval: 'daily' },
  storage: { roots: [] },
  ...(hostRunner ? { hostRunner } : {}),
});

describe('macOS host runner tile', () => {
  it('is absent from a host that composes no host runner', async () => {
    renderWith({ status: async () => ({ ok: true, value: status() }) }, <ForgeHostDashboard />);
    await screen.findByTestId('tile-runners');
    expect(screen.queryByTestId('tile-host-runner')).toBeNull();
  });

  it('says plainly it is not a container, and shows what does not hold, problems, refusals and recent jobs', async () => {
    renderWith({ status: async () => ({ ok: true, value: status(host) }) }, <ForgeHostDashboard />);
    const tile = await screen.findByTestId('tile-host-runner');
    expect(within(tile).getByTestId('host-runner-warning').textContent).toMatch(/^Not a container\./);
    expect(within(tile).getByTestId('host-runner-guarantees').textContent).toContain('does not hold: no proxy and no allowlist');
    expect(within(tile).getByTestId('host-runner-findings').textContent).toContain('chmod o-rwx');
    expect(within(tile).getByTestId('host-runner-findings').textContent).not.toContain('midnite-ci exists');
    expect(within(tile).getByTestId('host-runner-refusals').textContent).toContain('gate-native: fork pull request');
    expect(within(tile).getByTestId('host-runner-recent').textContent).toContain('passed · 10 min');
  });

  it('lists missing tools with the admin fix (L.5) and names a remote Mac with its reachability note (L.6)', async () => {
    const withTools: ForgeHostHostRunnerStatus = {
      ...host,
      toolchain: [
        {
          repo: 'bilo/midnite-studio',
          runId: 20,
          job: 'gate-native',
          action: 'actions/setup-node',
          tool: 'node',
          version: '22',
          message: 'actions/setup-node asks for node 22; the host toolchain has 24.22.2 and a job cannot install one.',
          fix: 'sudo env PROTO_HOME=/tc/proto /opt/homebrew/bin/proto install node 22',
          at: '2026-12-03T10:00:00Z',
        },
      ],
      target: { kind: 'remote', remoteMac: 'admin@mac-mini.local', note: 'turn on reachability' },
    };
    renderWith({ status: async () => ({ ok: true, value: status(withTools) }) }, <ForgeHostDashboard />);
    const tile = await screen.findByTestId('tile-host-runner');
    expect(within(tile).getByTestId('host-runner-toolchain').textContent).toContain('proto install node 22');
    expect(within(tile).getByTestId('host-runner-target').textContent).toContain('admin@mac-mini.local over SSH. turn on reachability');
  });

  it('shows no target line for this Mac, the default', async () => {
    renderWith({ status: async () => ({ ok: true, value: status({ ...host, target: { kind: 'local' } }) }) }, <ForgeHostDashboard />);
    await screen.findByTestId('tile-host-runner');
    expect(screen.queryByTestId('host-runner-target')).toBeNull();
  });

  it('generates the setup steps on request and marks the admin ones', async () => {
    const hostRunnerSetup = vi.fn(async () => ({
      ok: true as const,
      value: { staged: ['/s/supervisor.sh'], steps: [{ title: 'Create the account', admin: true, commands: ['sudo dscl . -create /Users/midnite-ci'] }] },
    }));
    renderWith({ status: async () => ({ ok: true, value: status(host) }), hostRunnerSetup }, <ForgeHostDashboard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Generate setup steps' }));
    const steps = await screen.findByTestId('host-runner-steps');
    expect(steps.textContent).toContain('Create the account (admin)');
    expect(steps.textContent).toContain('sudo dscl . -create /Users/midnite-ci');
    expect(hostRunnerSetup).toHaveBeenCalledTimes(1);
  });

  it('shows a setup failure as an alert', async () => {
    renderWith(
      { status: async () => ({ ok: true, value: status(host) }), hostRunnerSetup: async () => ({ ok: false, kind: 'error', message: 'No free account id' }) },
      <ForgeHostDashboard />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Generate setup steps' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('No free account id'));
  });
});

describe('hostRunnerTrustParse', () => {
  it('reads one repository per line, de-duplicated, with an optional time limit', () => {
    expect(hostRunnerTrustParse('bilo/midnite-studio\nbilo/midnite-studio, bilo/other\n', '')).toEqual({ ok: true, value: { trustedRepos: ['bilo/midnite-studio', 'bilo/other'] } });
    expect(hostRunnerTrustParse('', '30')).toEqual({ ok: true, value: { trustedRepos: [], timeoutMinutes: 30 } });
  });

  it('names the first bad repository, and refuses a bad time limit', () => {
    expect(hostRunnerTrustParse('bilo/ok\nnot-a-repo', '')).toEqual({ ok: false, message: '“not-a-repo” is not a repository. Use owner/name.' });
    expect(hostRunnerTrustParse('bilo/ok', '9999')).toMatchObject({ ok: false, message: expect.stringContaining('1 to 360') });
  });

  it('keeps an empty remote Mac out of the settings, and takes or refuses a user@host', () => {
    expect(hostRunnerTrustParse('a/b', '', '  ')).toEqual({ ok: true, value: { trustedRepos: ['a/b'] } });
    expect(hostRunnerTrustParse('a/b', '', 'admin@mac-mini.local')).toEqual({ ok: true, value: { trustedRepos: ['a/b'], remoteMac: 'admin@mac-mini.local' } });
    expect(hostRunnerTrustParse('a/b', '', 'mac-mini')).toMatchObject({ ok: false, message: expect.stringContaining('user@host') });
  });
});

describe('HostRunnerTrustSection', () => {
  it('saves the parsed list', () => {
    const onSave = vi.fn();
    render(<HostRunnerTrustSection hostRunner={{ trustedRepos: ['a/b'] }} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText('Trusted repositories'), { target: { value: 'a/b\nc/d' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save trusted repositories' }));
    expect(onSave).toHaveBeenCalledWith({ trustedRepos: ['a/b', 'c/d'] });
  });

  it('saves a remote Mac with the list (L.6)', () => {
    const onSave = vi.fn();
    render(<HostRunnerTrustSection hostRunner={{ trustedRepos: ['a/b'] }} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText('Remote Mac'), { target: { value: 'admin@mac-mini.local' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save trusted repositories' }));
    expect(onSave).toHaveBeenCalledWith({ trustedRepos: ['a/b'], remoteMac: 'admin@mac-mini.local' });
  });
});
