import type { MidniteStudioBridge, OllamaAppState } from '@midnite/studio-shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { OllamaAppSection } from './ollama-app-section';

const mocks = vi.hoisted(() => ({ openExternal: vi.fn(), submitCommand: vi.fn() }));
vi.mock('../../../services/queries', () => ({ openExternal: mocks.openExternal }));
vi.mock('../../terminal/submit-command', () => ({ submitCommand: mocks.submitCommand }));

const CONFIG = {
  exposeToNetwork: false,
  allowBrowserOrigins: false,
  modelsDir: null,
  contextLength: null,
  cloudDisabled: false,
  autoUpdate: true,
};
const READY: OllamaAppState = { installed: true, running: true, config: CONFIG, reason: null };

function renderSection(state: OllamaAppState) {
  const set = vi.fn(async (patch: object) => ({
    ok: true as const,
    value: { ...state, config: { ...CONFIG, ...patch } },
  }));
  (window as unknown as { midniteStudio: unknown }).midniteStudio = {
    ollama: { status: async () => ({ reachable: false, version: null, host: '' }), app: { get: async () => state, set } },
  } as unknown as MidniteStudioBridge;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <OllamaAppSection />
    </QueryClientProvider>,
  );
  return set;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
});

describe('OllamaAppSection', () => {
  it('offers the three official installs when the app is missing', async () => {
    renderSection({ installed: false, running: false, config: null, reason: 'not-installed' });
    fireEvent.click(await screen.findByRole('button', { name: /homebrew/i }));
    expect(mocks.submitCommand).toHaveBeenLastCalledWith('brew install --cask ollama-app', 'Install Ollama');
    fireEvent.click(screen.getByRole('button', { name: /script/i }));
    expect(mocks.submitCommand).toHaveBeenLastCalledWith('curl -fsSL https://ollama.com/install.sh | sh', 'Install Ollama');
    fireEvent.click(screen.getByRole('button', { name: /disk image/i }));
    expect(mocks.openExternal).toHaveBeenCalledWith('https://ollama.com/download/Ollama.dmg');
  });

  it('collects edits and sends only what changed, on Apply', async () => {
    const set = renderSection(READY);
    fireEvent.click(await screen.findByRole('switch', { name: /expose ollama/i }));
    const cloud = screen.getByRole('switch', { name: /cloud models/i });
    fireEvent.click(cloud);
    fireEvent.click(cloud);
    expect(set).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Apply and restart Ollama' }));
    await waitFor(() => expect(set).toHaveBeenCalledWith({ exposeToNetwork: true }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /apply/i })).toBeNull());
  });

  it('does not talk of a restart when Ollama is not running', async () => {
    renderSection({ ...READY, running: false });
    fireEvent.click(await screen.findByRole('switch', { name: /updates/i }));
    expect(screen.getByRole('button', { name: 'Apply' })).toBeTruthy();
  });
});
