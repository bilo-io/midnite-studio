import { act, cleanup, fireEvent, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MidniteStudioBridge } from '@midnite/studio-shared';

import { DialogHost } from '../components/dialog-host';
import { useUiStore } from '../store/ui-store';
import { shortContextRequest, useLocalLaunchGuard } from './local-launch-guard';

function installBridge(contextLength: number | null, app?: () => Promise<unknown>) {
  const config = { contextLength };
  window.midniteStudio = {
    ollama: {
      settings: { get: async () => ({ host: null, defaultModel: null, launchCli: 'claude' }) },
      app: { get: app ?? (async () => ({ installed: true, running: true, reason: null, config, autoContextCeiling: 32768 })) },
      show: async () => ({ ok: true, value: { parameters: null, contextLength: 262144 } }),
    },
  } as unknown as MidniteStudioBridge;
}

async function launch(cli: 'claude' | null) {
  const open = vi.fn();
  const { result } = renderHook(() => useLocalLaunchGuard(), { wrapper: DialogHost });
  await act(async () => result.current({ model: 'qwen3.5:4b', cli }, open));
  return open;
}

afterEach(() => {
  cleanup();
  delete (window as { midniteStudio?: unknown }).midniteStudio;
});

describe('useLocalLaunchGuard', () => {
  it('warns when the context is too short, and opens only if told to', async () => {
    installBridge(null);
    const open = await launch('claude');
    const dialog = await screen.findByRole('dialog', { name: 'Not enough context for Claude Code' });
    expect(dialog.textContent).toContain('at most 32k tokens');
    expect(dialog.textContent).not.toContain('Checking what this affects');
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Open anyway' }));
    expect(open).toHaveBeenCalledOnce();
  });

  it('leads to Ollama settings and closes, without opening anything', async () => {
    installBridge(4096);
    const open = await launch('claude');
    fireEvent.click(await screen.findByRole('button', { name: 'Open Ollama settings' }));
    expect(useUiStore.getState()).toMatchObject({ activeView: 'settings', settingsPage: 'ollama' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('opens straight away with enough context, for plain chat, and when the check fails', async () => {
    installBridge(65536);
    expect(await launch('claude')).toHaveBeenCalledOnce();
    installBridge(4096);
    expect(await launch(null)).toHaveBeenCalledOnce();
    installBridge(null, () => Promise.reject(new Error('no answer')));
    expect(await launch('claude')).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('shortContextRequest', () => {
  it('names the fix that fits the cause', () => {
    const request = (cause: 'model-setting' | 'model-limit') => shortContextRequest({ tokens: 8192, cause }, 'tiny', 'codex');
    expect(request('model-setting')).toMatchObject({ secondaryLabel: 'Open Models', body: expect.stringContaining('tiny is set to 8k') });
    expect(request('model-limit').secondaryLabel).toBeUndefined();
  });
});
