import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { fixtures } from '../../../test-support/fixtures';
import { renderView } from '../../../test-support/render';
import { useMetricsStore } from '../../store/metrics-store';
import { StatusBar } from '../status-bar/status-bar';

/**
 * Migrated from `e2e/footer-monitor.spec.ts` (Phase 116 Theme C, small-spec audit): the footer
 * monitor assembled in the real `StatusBar` and fed a live sample stream through the mock bridge.
 * Pure DOM (svg children, aria, the bridge's recorded `metrics.start` calls), so it runs under
 * jsdom. The flyout colour test stays in Playwright: it compares computed `color`.
 */
const START = 1_700_000_000_000;

const full = (index: number) => ({
  at: START + index * 2_000,
  cpu: 20 + index * 5,
  memory: 55,
  gpu: 30,
  disk: 72,
  memoryBytes: { used: 17_600_000_000, total: 32_000_000_000 },
  diskBytes: { used: 720_000_000_000, total: 1_000_000_000_000 },
  cpuInfo: { cores: 10, load1: 2.4 },
});

const EVEN = [0, 1, 2, 3, 4, 5].map(full);

type MetricsCall = { intervalMs: number; freshDisk?: boolean; stopped?: boolean };
const cadences = (): MetricsCall[] =>
  (window as unknown as { __mstudioMetrics: MetricsCall[] }).__mstudioMetrics;

async function open() {
  renderView(<StatusBar />, {
    fixtures: { ...fixtures, metricsSamples: EVEN },
    uiState: { selectedRepoId: 'repo-1' },
  });
  return screen.findByTestId('monitor-cluster');
}

afterEach(() => {
  cleanup();
  useMetricsStore.getState().reset();
});

describe('footer monitor, assembled through the real bridge', () => {
  it('disk is drawn as a ring, because capacity does not move', async () => {
    await open();

    // Scoped to the chart's own svg: the metric icon is itself a multi-path glyph.
    const cpu = screen.getByTestId('metric-cpu');
    const cpuChart = cpu.querySelector('svg:not([data-testid="metric-icon-cpu"])')!;
    expect(cpuChart.querySelectorAll('path')).toHaveLength(2);
    expect(cpuChart.querySelectorAll('circle')).toHaveLength(0);

    const disk = screen.getByTestId('metric-disk');
    const diskChart = disk.querySelector('svg:not([data-testid="metric-icon-disk"])')!;
    expect(diskChart.querySelectorAll('circle')).toHaveLength(2);
    expect(diskChart.querySelectorAll('path')).toHaveLength(0);

    expect(disk.textContent).toMatch(/72%/);
    expect(disk.getAttribute('aria-label')).toMatch(/(?:Disk|HDD) 72 percent/);
  });

  it('opening the flyout escalates the sampling cadence, closing drops it back', async () => {
    const cluster = await open();
    await waitFor(() => expect(cadences().at(-1)?.intervalMs).toBe(5_000));

    fireEvent.click(cluster);
    await screen.findByTestId('monitor-cluster-panel');
    // 2s, and a forced disk read: a stale capacity figure is visible on the gauge.
    await waitFor(() => expect(cadences().at(-1)?.intervalMs).toBe(2_000));
    expect(cadences().at(-1)?.freshDisk).toBe(true);

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('monitor-cluster-panel')).toBeNull());
    await waitFor(() => expect(cadences().at(-1)?.intervalMs).toBe(5_000));
  });

  it('the terminal toggle sits in the same bar as the cluster', async () => {
    await open();
    const bar = screen.getByTestId('status-bar');
    expect(within(bar).getByRole('button', { name: 'Toggle Terminal' })).toBeTruthy();
    expect(within(bar).getByTestId('monitor-cluster')).toBeTruthy();
  });
});
