// vitest/jsdom: composition and the home view over a mock bridge — none of it needs a real browser.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FEATURE_PACKAGE_SPLITS, FEATURE_PLACEMENT, placementOwners } from '@midnite/studio-shared';

import { MediaApp } from './media-app';
import { MEDIA_APP, MEDIA_TABS } from './media-manifest';

const library = {
  roots: vi.fn().mockResolvedValue({ roots: [] }),
  addRoot: vi.fn().mockResolvedValue({ ok: true, value: { root: null } }),
  removeRoot: vi.fn(),
  scan: vi.fn(),
  items: vi.fn().mockResolvedValue({ items: [] }),
  progress: vi.fn(),
  clearProgress: vi.fn(),
  settings: vi.fn().mockResolvedValue({
    settings: { onlineMetadata: false, onlineProvider: 'tmdb' },
    onlineKeyAvailable: false,
  }),
  setSettings: vi.fn().mockResolvedValue({ ok: true }),
  onChanged: vi.fn(() => () => undefined),
  onScanProgress: vi.fn(() => () => undefined),
};
const media = { library, onChanged: vi.fn(() => () => undefined) };

let onReportOpen: (() => void) | null = null;
const report = {
  onOpen: vi.fn((handler: () => void) => {
    onReportOpen = handler;
    return () => undefined;
  }),
  bundle: vi.fn(async () => ({ text: '' })),
  ghStatus: vi.fn(async () => ({ reason: 'ready', binPath: '/usr/bin/gh', hint: '' })),
};

beforeEach(() => {
  localStorage.clear();
  window.midniteStudio = { media, report } as unknown as typeof window.midniteStudio;
});

afterEach(() => {
  cleanup();
  window.midniteStudio = undefined;
  vi.clearAllMocks();
});

describe('Media composition', () => {
  it('is placed with the media folder, and the Library feature is placed with it alone', () => {
    expect(placementOwners(FEATURE_PLACEMENT.media)).toContain(MEDIA_APP.id);
    expect(FEATURE_PACKAGE_SPLITS['media-library'].placement).toBe(MEDIA_APP.id);
  });

  it('registers the Library tab, and nothing else', () => {
    expect(MEDIA_TABS.map((t) => t.id)).toEqual(['library']);
  });

  it("wears the launcher catalog's accent", () => {
    expect(MEDIA_APP.accent).toBe('#facc15');
  });
});

describe('Media home view', () => {
  it('opens on the Library with only it (after the pinned Dashboard) in the rail, and offers to add a folder', async () => {
    render(<MediaApp />);
    expect(screen.getByRole('img', { name: 'Midnyte Media' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeDefined();
    const rail = within(screen.getByRole('navigation', { name: 'Views' }));
    expect(rail.getAllByRole('link').map((l) => l.getAttribute('aria-label') ?? l.textContent)).toEqual(['Dashboard', 'Library']);
    expect(screen.queryAllByRole('tab')).toEqual([]);
    await waitFor(() => expect(library.roots).toHaveBeenCalled());
    fireEvent.click(await screen.findByRole('button', { name: 'Add a folder…' }));
    await waitFor(() => expect(library.addRoot).toHaveBeenCalled());
  });

  it('keeps online metadata off and points at Vault for the key — no key field in this renderer', async () => {
    render(<MediaApp />);
    const toggle = (await screen.findByRole('switch')) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(screen.getByText('Off: nothing leaves this computer.')).toBeDefined();
    expect(screen.getByText('Add a TMDB key in Vault and grant it to Midnyte Media.')).toBeDefined();
    expect(screen.queryByLabelText(/api key/i)).toBeNull();
  });
});

describe('Media Report an Issue', () => {
  it('mounts the dialog for midnite-media: the Help menu event opens it', async () => {
    render(<MediaApp />);
    await waitFor(() => expect(onReportOpen).not.toBeNull());
    expect(screen.queryByText('Report an issue')).toBeNull();
    act(() => onReportOpen?.());
    expect(await screen.findByText('Report an issue')).toBeDefined();
  });
});
