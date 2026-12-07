// vitest/jsdom: composition and the home view over a mock bridge — none of it needs a real browser.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { FEATURE_PACKAGE_SPLITS, FEATURE_PLACEMENT, placementOwners } from '@midnite/studio-shared';

import { GAMEDEV_REPO_ID as MAIN_REPO_ID } from '../manifest';
import { GAMEDEV_REPO_ID } from './compose/gamedev-host';
import { GameDevApp } from './gamedev-app';
import { GAMEDEV_APP, GAMEDEV_ASSET_TABS, GAMEDEV_ENGINE_TABS, GAMEDEV_TABS } from './gamedev-manifest';

const ok = <T,>(value: T) => ({ ok: true as const, value });
const off = () => () => undefined;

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
  window.localStorage.clear();
  (window as unknown as { midniteStudio: unknown }).midniteStudio = {
    report,
    games: {
      settings: { get: vi.fn().mockResolvedValue({ settings: { root: null, defaultEngine: 'phaser', pauseWhenEditing: true }, resolvedRoot: '/games', issue: null }), set: vi.fn() },
      list: vi.fn().mockResolvedValue({ games: [] }),
      onChanged: vi.fn(off),
      onOpen: vi.fn(off),
      onRunState: vi.fn(off),
      onConsole: vi.fn(off),
      onPopState: vi.fn(off),
      popped: vi.fn().mockResolvedValue({ popped: [] }),
      setBounds: vi.fn(),
      setVisible: vi.fn(),
    },
    media: {
      project: { list: vi.fn().mockResolvedValue(ok([])), create: vi.fn(), rename: vi.fn(), remove: vi.fn() },
      file: { list: vi.fn().mockResolvedValue(ok([])), read: vi.fn(), write: vi.fn(), rename: vi.fn(), remove: vi.fn() },
      ffmpegStatus: vi.fn().mockResolvedValue({ found: false, reason: 'none' }),
      onChanged: vi.fn(off),
      onExportProgress: vi.fn(off),
      map: { onOpen: vi.fn(off), onCaptureProgress: vi.fn(off), sources: vi.fn().mockResolvedValue({ sources: [] }) },
      terrain: { onOpen: vi.fn(off), onProgress: vi.fn(off), onChanged: vi.fn(off), library: vi.fn().mockResolvedValue(ok({})) },
      sprite: { onOpen: vi.fn(off), onProgress: vi.fn(off), onChanged: vi.fn(off), onRenderRequest: vi.fn(off), library: vi.fn().mockResolvedValue(ok({})) },
      model: {
        onOpen: vi.fn(off),
        onProgress: vi.fn(off),
        onChanged: vi.fn(off),
        providers: vi.fn().mockResolvedValue({ providers: { ollama: { available: false, reason: 'Ollama is not running.', models: [] } } }),
        library: { migrate: vi.fn().mockResolvedValue(ok({})), list: vi.fn().mockResolvedValue(ok({ tree: [] })) },
        sf3d: { status: vi.fn().mockResolvedValue(ok({ state: 'unavailable', consent: null, bytesOnDisk: 0, totalBytes: 0, reason: 'No SF3D here.' })), onProgress: vi.fn(off) },
      },
    },
  };
});
afterEach(cleanup);

describe('Midnyte GameDev', () => {
  it('is the launcher catalog tile: the Game Engine, and Assets with its five tabs', () => {
    expect(GAMEDEV_APP.accent).toBe('#10b981');
    expect(GAMEDEV_APP.nav.views.map((v) => v.label)).toEqual(['Game Engine', 'Assets']);
    expect(GAMEDEV_ENGINE_TABS.map((t) => t.id)).toEqual(['game']);
    expect(GAMEDEV_ASSET_TABS.map((t) => t.id)).toEqual(['sprite', 'model', 'animation', 'terrain', 'map']);
    expect(GAMEDEV_ASSET_TABS.map((t) => t.label)).toEqual(['Sprites', 'Modeling', 'Animation', 'Terrain', 'Maps']);
    expect(GAMEDEV_TABS).toHaveLength(6);
  });

  it('composes the five media packages the placement map gives it, and nothing else', () => {
    for (const name of ['media-map', 'media-terrain', 'media-sprite', 'media-model', 'media-game'] as const) {
      expect(FEATURE_PACKAGE_SPLITS[name].placement).toBe('gamedev');
    }
    expect(placementOwners(FEATURE_PLACEMENT.media)).toContain('gamedev');
  });

  it('scopes the renderer and main to the same single repository id', () => {
    expect(GAMEDEV_REPO_ID).toBe(MAIN_REPO_ID);
  });

  it('opens on the Game Engine, with the two rail rows Game Engine and Assets', async () => {
    render(<GameDevApp />);
    expect(screen.getByRole('img', { name: 'Midnyte GameDev' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
    // The Game Engine's own strip is Levels | Editor | Preview, inside its "Game view" tablist.
    for (const tab of screen.queryAllByRole('tab')) expect(tab.closest('[role="tablist"]')?.getAttribute('aria-label')).toBe('Game view');
    await waitFor(() => {
      for (const label of ['Game Engine', 'Assets']) expect(screen.getAllByLabelText(label).length).toBeGreaterThan(0);
      for (const label of ['Levels', 'Editor', 'Preview']) expect(screen.getByRole('tab', { name: label })).toBeTruthy();
    });
  });

  it('opens Assets with Sprites, Modeling, Animation, Terrain and Maps, then the Modeling tab on the plain host: the explorer and an engine picker with Ollama only, no agent', async () => {
    render(<GameDevApp />);
    fireEvent.click((await screen.findAllByLabelText('Assets'))[0]!);
    await waitFor(() => {
      for (const label of ['Sprites', 'Modeling', 'Animation', 'Terrain', 'Maps']) expect(screen.getAllByLabelText(label).length).toBeGreaterThan(0);
    });
    fireEvent.click((await screen.findAllByLabelText('Modeling'))[0]!);
    expect(await screen.findByTestId('model-explorer')).toBeTruthy();
    expect(await screen.findByTestId('model-ollama-down')).toBeTruthy();
    const engine = (await screen.findByTestId('model-picker')) as HTMLSelectElement;
    expect([...engine.options].map((o) => o.value)).toEqual(['ollama']);
  });

  it('mounts the sprite render host at its root, so a "render from 3D" job has a window to draw in', async () => {
    render(<GameDevApp />);
    const sprite = (window as unknown as { midniteStudio: { media: { sprite: { onRenderRequest: Mock } } } }).midniteStudio.media.sprite;
    await waitFor(() => expect(sprite.onRenderRequest).toHaveBeenCalled());
  });
});

describe('GameDev Report an Issue', () => {
  it('mounts the dialog for midnite-gamedev: the Help menu event opens it', async () => {
    render(<GameDevApp />);
    await waitFor(() => expect(onReportOpen).not.toBeNull());
    expect(screen.queryByText('Report an issue')).toBeNull();
    act(() => onReportOpen?.());
    expect(await screen.findByText('Report an issue')).toBeDefined();
  });
});
