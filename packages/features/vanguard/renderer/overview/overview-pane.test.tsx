// vitest/jsdom: the board over a mock bridge: states, click-through, persistence and editing. No layout is asserted.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';
import type { SecurityFinding } from '@midnite/studio-shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VanguardPage } from '../vanguard-page';
import { useVanguardUi } from '../vanguard-ui-store';
import { defaultOverviewLayout, OVERVIEW_STORAGE_KEY, useOverviewBoard } from './overview-store';

const finding = (over: Partial<SecurityFinding>): SecurityFinding => ({
  id: 'f1',
  fingerprint: 'fp',
  source: 'vanguard',
  severity: 'critical',
  category: 'malware',
  title: 'Known trojan',
  detail: 'It matched.',
  evidence: [],
  remediation: [],
  firstSeen: Date.now(),
  lastSeen: Date.now(),
  count: 1,
  status: 'open',
  ...over,
});

const list = vi.fn();
const sensors = vi.fn();
const connections = vi.fn();
const status = vi.fn();
const responseState = vi.fn();
const cyberThreatsGet = vi.fn();
const cyberThreatsRefresh = vi.fn();
const ledgerHandlers = new Set<() => void>();
const ledgerChanged = (): void => ledgerHandlers.forEach((handler) => handler());

const SENSOR = { id: 'integrity', label: 'Integrity', description: '', state: 'idle', enabled: true, lastRunAt: Date.now(), lastDurationMs: 1, lastFindings: 0 };

beforeEach(() => {
  localStorage.clear();
  useOverviewBoard.setState({ layout: defaultOverviewLayout() });
  useVanguardUi.setState({ tab: 'overview', findingsSeed: null });
  list.mockResolvedValue({ findings: [finding({}), finding({ id: 'f2', severity: 'low', category: 'config', title: 'Odd env' })] });
  sensors.mockResolvedValue({ active: true, sensors: [SENSOR] });
  connections.mockResolvedValue({
    at: Date.now(),
    active: true,
    connections: [{ pid: 9, command: 'curl', role: 'agent', protocol: 'TCP', remoteHost: '10.0.0.9', remotePort: 443, flagged: { severity: 'high', reason: 'Not seen before' } }],
  });
  status.mockResolvedValue({ engines: [{ id: 'builtin', label: 'Built-in', installed: true }], running: false, queued: 0, last: null });
  responseState.mockResolvedValue({ quarantineDir: '/q', quarantine: [], unavailable: {} });
  cyberThreatsGet.mockResolvedValue({
    ok: true,
    snapshot: { fetchedAt: Date.now(), fromCache: true, stale: false, incidents: [], sources: [] },
  });
  cyberThreatsRefresh.mockResolvedValue({
    ok: true,
    snapshot: { fetchedAt: Date.now(), fromCache: false, stale: false, incidents: [], sources: [] },
  });
  window.midniteStudio = {
    vanguard: {
      findings: {
        list,
        onChanged: (handler: () => void) => {
          ledgerHandlers.add(handler);
          return () => ledgerHandlers.delete(handler);
        },
      },
      sensors,
      connections,
      responseState,
      malware: { status },
      cyberThreats: {
        get: cyberThreatsGet,
        refresh: cyberThreatsRefresh,
        onChanged: () => () => undefined,
      },
      viewOpened: vi.fn().mockResolvedValue({ active: true, sensors: [] }),
      onChanged: () => () => undefined,
    },
  } as unknown as typeof window.midniteStudio;
});

afterEach(() => {
  cleanup();
  window.midniteStudio = undefined;
  vi.clearAllMocks();
});

function open(): void {
  const kit = createFrameChrome();
  render(
    <FrameChromeProvider chrome={kit.chrome}>
      <VanguardPage />
    </FrameChromeProvider>,
  );
}
const widget = (name: string) => screen.getByRole('region', { name });

describe('Guardian Overview', () => {
  it('is the first tab and shows the posture with its rule', async () => {
    open();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Overview', 'Findings', 'Sensors', 'Network']);
    expect(await within(widget('Security posture')).findByText('Act now', { selector: '[data-posture]' })).toBeDefined();
    expect(widget('Security posture').textContent).toContain('At least one critical finding is open.');
  });

  it('opens Findings filtered by severity from the ring’s legend', async () => {
    open();
    fireEvent.click(await within(widget('Open by severity')).findByRole('button', { name: /Low/ }));
    expect(useVanguardUi.getState().tab).toBe('findings');
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ severity: 'low', status: 'open' }));
    expect((screen.getByLabelText('Severity') as HTMLSelectElement).value).toBe('low');
  });

  it('opens Findings filtered by category, and one finding with its detail', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'malware: 1 open (1 critical)' }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ category: 'malware', status: 'open' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    fireEvent.click(await within(widget('Newest critical and high')).findByRole('button', { name: /Known trojan/ }));
    expect((await screen.findByRole('region', { name: 'Finding detail' })).textContent).toContain('It matched.');
  });

  it('opens Findings unfiltered from the tab strip after a filtered visit', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'malware: 1 open (1 critical)' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Findings' }));
    expect((screen.getByLabelText('Category') as HTMLSelectElement).value).toBe('');
  });

  it('leads to Network from a flagged connection, and to Sensors from a widget’s own space', async () => {
    open();
    fireEvent.click(await within(widget('Live connections')).findByRole('button', { name: /10\.0\.0\.9:443/ }));
    expect(useVanguardUi.getState().tab).toBe('network');
    act(() => useVanguardUi.getState().setTab('overview'));
    fireEvent.click(await within(widget('Sensor health')).findByText('of 1 watching'));
    expect(useVanguardUi.getState().tab).toBe('sensors');
  });

  it('says when the sensors are paused, and never calls that clear', async () => {
    list.mockResolvedValue({ findings: [] });
    sensors.mockResolvedValue({ active: false, sensors: [SENSOR] });
    open();
    expect(await screen.findByText('Unknown', { selector: '[data-posture]' })).toBeDefined();
    expect(widget('Sensor health').textContent).toContain('Sensors are paused');
    expect(widget('Open by severity').textContent).toContain('Nothing open');
  });

  it('shows a failed read as an error that can be retried, not a skeleton', async () => {
    list.mockRejectedValueOnce(new Error('ledger locked'));
    open();
    const alert = await within(widget('Open by severity')).findByRole('alert');
    expect(alert.textContent).toContain('Could not read the findings.');
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await within(widget('Open by severity')).findByRole('button', { name: /Critical/ })).toBeDefined();
  });

  it('treats a read that answers nothing as failed', async () => {
    status.mockResolvedValue(null);
    open();
    expect(await within(widget('Malware scan')).findByText('Could not read the scanner.')).toBeDefined();
  });

  it('keeps the last figures through a failed refresh and says so', async () => {
    open();
    await within(widget('Open by severity')).findByRole('button', { name: /Critical/ });
    list.mockRejectedValue(new Error('ledger locked'));
    act(() => ledgerChanged());
    expect(await screen.findByText(/last refresh failed/)).toBeDefined();
    expect(within(widget('Open by severity')).getByRole('button', { name: /Critical/ })).toBeDefined();
  });

  it('turns a burst of ledger changes into one read', async () => {
    open();
    await within(widget('Open by severity')).findByRole('button', { name: /Critical/ });
    const before = list.mock.calls.length;
    act(() => {
      for (let i = 0; i < 50; i += 1) ledgerChanged();
    });
    await waitFor(() => expect(list.mock.calls.length).toBe(before + 1));
  });

  it('removes, adds back and resets widgets, and stores the arrangement', async () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Triage' }));
    expect(screen.queryByRole('region', { name: 'Triage' })).toBeNull();
    expect(localStorage.getItem(OVERVIEW_STORAGE_KEY)).not.toContain('triage');
    fireEvent.click(screen.getByRole('button', { name: 'Add widget' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Add widget' })).getByRole('button', { name: /Triage/ }));
    expect(widget('Triage')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Reset layout' }));
    expect(useOverviewBoard.getState().layout).toEqual(defaultOverviewLayout());
  });

  it('restores a stored arrangement and falls back from a corrupt one', async () => {
    const put = (layout: unknown) => localStorage.setItem(OVERVIEW_STORAGE_KEY, JSON.stringify({ state: { layout }, version: 0 }));
    put([{ i: 'network', x: 0, y: 0, w: 6, h: 9 }, { i: 'retired-widget', x: 0, y: 9, w: 3, h: 3 }]);
    await useOverviewBoard.persist.rehydrate();
    expect(useOverviewBoard.getState().layout).toEqual([{ i: 'network', x: 0, y: 0, w: 6, h: 9 }]);
    useOverviewBoard.setState({ layout: defaultOverviewLayout() });
    put('garbage');
    await useOverviewBoard.persist.rehydrate();
    expect(useOverviewBoard.getState().layout).toEqual(defaultOverviewLayout());
  });

  it('keeps the user on Overview when clicking inside the Global cyberattacks globe tile', async () => {
    open();
    const globeCanvas = await within(widget('Global cyberattacks')).findByTestId(
      'hologram-globe-canvas',
    );
    fireEvent.click(globeCanvas);
    expect(useVanguardUi.getState().tab).toBe('overview');
  });
});
