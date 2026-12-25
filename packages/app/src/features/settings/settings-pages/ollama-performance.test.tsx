import type { MidniteStudioBridge, OllamaSpeedTest } from '@midnite/studio-shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { OllamaPerformance } from './ollama-performance';

const HOST = 'http://127.0.0.1:11434';
const speed = (over: Partial<OllamaSpeedTest> = {}): OllamaSpeedTest => ({
  digest: 'd1',
  host: HOST,
  readPerSecond: 1720,
  writePerSecond: 62,
  testedAt: '2026-12-25T00:00:00Z',
  ...over,
});

function setup(over: { speedTests?: Record<string, OllamaSpeedTest>; local?: boolean; defaultModel?: string } = {}) {
  const speedTest = vi.fn(() => new Promise(() => {}));
  const set = vi.fn().mockResolvedValue({ ok: true, value: { host: null, defaultModel: null, launchCli: null } });
  const model = (name: string, size: number) => ({ name, model: name, size, digest: 'd1', modifiedAt: null });
  (window as unknown as { midniteStudio: unknown }).midniteStudio = {
    ollama: {
      status: async () => ({ reachable: true, version: '1', host: HOST }),
      list: async () => ({
        ok: true,
        value: { models: [model('gemma4:latest', 9.5e9), model('qwen4:latest', 36e9), model('glm:cloud', 0)] },
      }),
      show: async () => ({ ok: true, value: { capabilities: ['completion', 'tools'], contextLength: 131072 } }),
      machine: async () => ({
        machine: over.local === false ? null : { chip: 'Apple M5', totalMemory: 24 * 1024 ** 3 },
      }),
      settings: {
        get: async () => ({
          host: null,
          defaultModel: over.defaultModel ?? null,
          launchCli: null,
          speedTests: over.speedTests,
        }),
        set,
      },
      speedTest,
    },
  } as unknown as MidniteStudioBridge;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <OllamaPerformance />
    </QueryClientProvider>,
  );
  return { speedTest, set };
}

afterEach(() => {
  cleanup();
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
});

const row = (name: string) => screen.findByRole('listitem', { name });

describe('OllamaPerformance', () => {
  it('marks what fits this Mac, offers no test for what does not, and leaves cloud models out', async () => {
    setup();
    await within(await row('gemma4:latest')).findByText('Fits');
    const big = await row('qwen4:latest');
    expect(within(big).getByText('Too big')).toBeTruthy();
    expect(within(big).queryByRole('button')).toBeNull();
    expect(screen.queryByText('glm:cloud')).toBeNull();
    expect(screen.getByText(/Apple M5 with 24 GB/)).toBeTruthy();
  });

  it('runs a test and says so while it does', async () => {
    const { speedTest } = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Test the speed of gemma4:latest' }));
    await screen.findByText('Testing…');
    expect(speedTest).toHaveBeenCalledWith({ model: 'gemma4:latest' });
  });

  it('shows a kept result and makes the suggested model the default', async () => {
    const { set } = setup({ speedTests: { 'gemma4:latest': speed() } });
    await screen.findByText(/reads 1,720 tokens\/s · writes 62 tokens\/s/);
    fireEvent.click(await screen.findByRole('button', { name: 'Use as default' }));
    await waitFor(() => expect(set).toHaveBeenCalledWith({ defaultModel: 'gemma4:latest' }));
  });

  it('says when the suggestion is already the default', async () => {
    setup({ speedTests: { 'gemma4:latest': speed() }, defaultModel: 'gemma4:latest' });
    expect(await screen.findByText('Already your default')).toBeTruthy();
  });

  it.each([
    ['the model was updated', speed({ digest: 'old' })],
    ['the server changed', speed({ host: 'http://10.0.0.5:11434' })],
  ])('drops a result when %s', async (_why, test) => {
    setup({ speedTests: { 'gemma4:latest': test } });
    await row('gemma4:latest');
    expect(screen.queryByText(/tokens\/s/)).toBeNull();
    expect(screen.getByText(/Test the models you use/)).toBeTruthy();
  });

  it('claims nothing about fit when the models run elsewhere', async () => {
    setup({ local: false });
    await screen.findByText(/another machine/);
    expect(screen.queryByText('Too big')).toBeNull();
  });
});
