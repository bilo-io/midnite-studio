import type { MidniteStudioBridge } from '@midnite/studio-shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useTerminalStore } from '../../terminal/terminal-store';
import { OllamaApplications } from './ollama-applications';

function setup({ installed = {} as Record<string, boolean>, defaultModel = 'mistral' as string | null, launchCli = null as string | null } = {}) {
  let settings = { host: null, defaultModel, launchCli };
  const set = vi.fn(async (patch: Partial<typeof settings>) => ({ ok: true, value: (settings = { ...settings, ...patch }) }));
  const writeText = vi.fn(async () => ({ ok: true }));
  const launchClis = vi.fn(async () => ({ clis: Object.entries(installed).map(([id, is]) => ({ id, installed: is })) }));
  const bridge = {
    ollama: {
      launchClis,
      list: async () => ({ ok: true, value: { models: [{ name: 'qwen3:14b' }] } }),
      settings: { get: async () => settings, set },
    },
    clipboard: { writeText },
    terminal: { save: vi.fn() },
  };
  (window as unknown as { midniteStudio: unknown }).midniteStudio = bridge as unknown as MidniteStudioBridge;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OllamaApplications />
    </QueryClientProvider>,
  );
  return { set, writeText, launchClis, row: (name: string) => within(screen.getByRole('listitem', { name })) };
}

afterEach(() => {
  cleanup();
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
  useTerminalStore.setState({ sessions: [], activeId: null, pendingInput: {} });
});

describe('OllamaApplications', () => {
  it('shows and copies each CLI’s command for the default model', async () => {
    const { row, writeText } = setup();
    for (const [name, id] of [['Claude Code', 'claude'], ['OpenCode', 'opencode'], ['Hermes Agent', 'hermes'], ['OpenClaw', 'openclaw']] as const) {
      await row(name).findByText(`ollama launch ${id} --model mistral`);
    }
    fireEvent.click(row('Hermes Agent').getByRole('button', { name: /copy/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith({ text: 'ollama launch hermes --model mistral' }));
  });

  it('uses an installed model when no default is set', async () => {
    const { row } = setup({ defaultModel: null });
    await row('Claude Code').findByText('ollama launch claude --model qwen3:14b');
  });

  it('offers Install only for a CLI known to be missing, and runs its installer in a terminal', async () => {
    const { row } = setup({ installed: { claude: true, openclaw: false } });
    fireEvent.click(await row('OpenClaw').findByRole('button', { name: 'Install OpenClaw' }));

    const { sessions, pendingInput } = useTerminalStore.getState();
    expect(sessions[0]?.title).toBe('Install OpenClaw');
    expect(pendingInput[sessions[0]!.id]).toBe('curl -fsSL https://openclaw.ai/install.sh | bash -s -- --no-onboard\r');
    // Installed, and unknown (the probe had no answer): neither is called missing.
    expect(row('Claude Code').queryByRole('button', { name: /^install/i })).toBeNull();
    expect(row('Hermes Agent').queryByRole('button', { name: /^install/i })).toBeNull();
  });

  it('still offers Install when the preferred CLI is missing', async () => {
    const { row } = setup({ installed: { hermes: false }, launchCli: 'hermes' });
    await row('Hermes Agent').findByRole('button', { name: 'Install Hermes Agent' });
    await row('Hermes Agent').findByText('Preferred');
  });

  it('makes a CLI the preferred one', async () => {
    const { row, set } = setup({ installed: { opencode: true } });
    const button = row('OpenCode').getByRole('button', { name: /preferred/i });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    await row('OpenCode').findByText('Preferred');
    expect(set).toHaveBeenCalledWith({ launchCli: 'opencode' });
  });
});
