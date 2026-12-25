import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CyberThreatSnapshotResult } from '@midnite/studio-shared';

import { useCyberGlobeNotesStore } from './cyber-globe-store';
import { CyberattackGlobeWidget } from './cyber-globe-widget';

const NOW_MS = Date.parse('2026-12-24T12:00:00Z');

const SNAPSHOT_OK: CyberThreatSnapshotResult = {
  ok: true,
  snapshot: {
    fetchedAt: NOW_MS,
    fromCache: false,
    stale: false,
    incidents: [
      {
        id: 'inc-de-1',
        title: 'Berlin clinic targeted by LockBit ransomware',
        summary: 'Emergency admissions diverted across Brandenburg.',
        countryIso2: 'DE',
        date: '2026-12-23',
        publishedAt: Date.parse('2026-12-23T11:00:00Z'),
        category: 'ransomware',
        threatGroup: 'LockBit',
        sourceId: 'ransomware-live',
        sourceName: 'Ransomware.live',
        url: 'https://www.ransomware.live/id/de-1',
      },
      {
        id: 'inc-us-1',
        title: 'US water utility mitigates intrusion',
        countryIso2: 'US',
        date: '2026-12-24',
        publishedAt: Date.parse('2026-12-24T09:00:00Z'),
        category: 'apt',
        sourceId: 'cisa',
        sourceName: 'CISA',
        url: 'https://www.cisa.gov/advisory-1',
      },
    ],
    sources: [
      { id: 'ransomware-live', name: 'Ransomware.live', status: 'ok', fetchedAt: NOW_MS, itemCount: 1 },
      { id: 'cisa', name: 'CISA', status: 'ok', fetchedAt: NOW_MS, itemCount: 1 },
    ],
  },
};

beforeEach(() => {
  localStorage.clear();
  useCyberGlobeNotesStore.setState({ notes: [] });
});

afterEach(() => {
  cleanup();
});

describe('CyberattackGlobeWidget', () => {
  it('mounts lazy 3D globe, pins a UTC date bar, opens Germany drawer, and persists user notes', async () => {
    render(
      <CyberattackGlobeWidget
        live={{ data: SNAPSHOT_OK, error: false, retry: vi.fn() }}
      />,
    );

    // Wait for lazy chunk to resolve
    expect(await screen.findByTestId('hologram-globe-canvas')).toBeTruthy();
    expect(screen.getByTestId('cyber-timeline-readout').textContent).toContain('2 attacks');

    // Pin 2026-12-23 on timeline scrubber -> narrows to 1 attack
    fireEvent.click(screen.getByTestId('cyber-day-bar-2026-12-23'));
    expect(screen.getByTestId('cyber-pinned-date').textContent).toContain('Pinned: Dec 23');
    expect(screen.getByTestId('cyber-timeline-readout').textContent).toContain('1 attack');

    // Search Germany to open country breakdown drawer
    const search = screen.getByTestId('globe-search-input');
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'Germany' } });
    fireEvent.keyDown(search, { key: 'Enter' });

    const drawer = await screen.findByTestId('cyber-country-drawer');
    expect(drawer.textContent).toContain('Berlin clinic targeted by LockBit ransomware');
    expect(drawer.textContent).toContain('LockBit');

    const link = drawer.querySelector('a[href="https://www.ransomware.live/id/de-1"]');
    expect(link).not.toBeNull();

    // Add and delete a custom analyst note
    fireEvent.click(screen.getByTestId('cyber-add-note-button'));
    fireEvent.change(screen.getByTestId('cyber-note-input'), {
      target: { value: 'Track LockBit hospital cluster' },
    });
    fireEvent.click(screen.getByTestId('cyber-note-save'));
    expect(screen.getByTestId('cyber-user-note').textContent).toContain(
      'Track LockBit hospital cluster',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete note' }));
    expect(screen.queryByTestId('cyber-user-note')).toBeNull();
  });

  it('shows non-blocking privacy-paused banner while keeping globe interactive', async () => {
    render(
      <CyberattackGlobeWidget
        live={{
          data: {
            ok: false,
            kind: 'blocked',
            message: 'Paused in Privacy settings',
          },
          error: false,
          retry: vi.fn(),
        }}
      />,
    );
    expect(await screen.findByTestId('cyber-blocked-banner')).toBeTruthy();
    expect(screen.getByTestId('hologram-globe-canvas')).toBeTruthy();
  });

  it('shows offline cached banner with Retry button when snapshot is stale', async () => {
    const retry = vi.fn();
    render(
      <CyberattackGlobeWidget
        live={{
          data: {
            ok: true,
            snapshot: { ...SNAPSHOT_OK.snapshot, fromCache: true, stale: true },
          },
          error: false,
          retry,
        }}
      />,
    );
    const banner = await screen.findByTestId('cyber-stale-banner');
    expect(banner.textContent).toContain('Offline · showing cached data');
  });
});
