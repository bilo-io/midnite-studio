// @vitest-environment node
import { EMPTY_OLLAMA_SETTINGS } from '@midnite/studio-shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { configureOllamaSettings, getOllamaSettings, resetOllamaSettingsState } from './settings-service';
import { readOllamaMachine, testOllamaSpeed } from './speed-test';

const HOST = 'http://127.0.0.1:11434';
const TIMINGS = {
  prompt_eval_count: 2500,
  prompt_eval_duration: 2.5e9,
  eval_count: 128,
  eval_duration: 2e9,
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function stubOllama(chat: () => Response | Promise<Response>) {
  const prompts: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: { body?: string }) => {
      if (String(url).endsWith('/api/tags')) return json({ models: [{ name: 'a:4b', digest: 'd1', size: 1 }] });
      prompts.push(JSON.parse(init?.body ?? '{}').messages[0].content);
      return chat();
    }),
  );
  return prompts;
}

beforeEach(() => {
  configureOllamaSettings({ load: async () => ({ ...EMPTY_OLLAMA_SETTINGS }), save: async () => {} });
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetOllamaSettingsState();
});

describe('testOllamaSpeed', () => {
  it('turns Ollama timings into speeds and keeps them with the settings', async () => {
    stubOllama(() => json(TIMINGS));
    const result = await testOllamaSpeed('a:4b', HOST);
    expect(result).toMatchObject({ readPerSecond: 1000, writePerSecond: 64, digest: 'd1', host: HOST });
    expect((await getOllamaSettings()).speedTests).toEqual({ 'a:4b': result });
  });

  it('sends a different prompt each run, so a cached one is never measured', async () => {
    const prompts = stubOllama(() => json(TIMINGS));
    await testOllamaSpeed('a:4b', HOST);
    await testOllamaSpeed('a:4b', HOST);
    expect(prompts[0]).not.toBe(prompts[1]);
  });

  it("passes on Ollama's own error, keeps nothing, and can run again", async () => {
    stubOllama(() => json({ error: 'model requires more system memory' }, 500));
    await expect(testOllamaSpeed('a:4b', HOST)).rejects.toThrow('model requires more system memory');
    expect((await getOllamaSettings()).speedTests).toBeUndefined();
    stubOllama(() => json(TIMINGS));
    await expect(testOllamaSpeed('a:4b', HOST)).resolves.toBeDefined();
  });

  it('refuses an answer without timings, and a model that is not installed', async () => {
    stubOllama(() => json({}));
    await expect(testOllamaSpeed('a:4b', HOST)).rejects.toThrow('no timings');
    await expect(testOllamaSpeed('b', HOST)).rejects.toThrow('not installed');
  });

  it('runs one test at a time', async () => {
    let finish = (_: Response) => {};
    stubOllama(() => new Promise<Response>((resolve) => (finish = resolve)));
    const first = testOllamaSpeed('a:4b', HOST);
    await expect(testOllamaSpeed('a:4b', HOST)).rejects.toThrow('Wait for the speed test of a:4b');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    finish(json(TIMINGS));
    await first;
  });
});

describe('readOllamaMachine', () => {
  it('describes this Mac only when the models run on it', () => {
    expect(readOllamaMachine(HOST)?.totalMemory).toBeGreaterThan(0);
    expect(readOllamaMachine('http://localhost:9999')).not.toBeNull();
    expect(readOllamaMachine('http://10.0.0.5:11434')).toBeNull();
  });
});
