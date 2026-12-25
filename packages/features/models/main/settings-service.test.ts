// @vitest-environment node
import type { OllamaSettings } from '@midnite/studio-shared';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  configureOllamaSettings,
  getConfiguredOllamaHost,
  getOllamaSettings,
  resetOllamaSettingsState,
  setOllamaSettings,
} from './settings-service';
import type { OllamaSettingsStore } from './settings-store';

function fakeStore(initial: OllamaSettings): OllamaSettingsStore & {
  saved: OllamaSettings[];
} {
  let state = initial;
  const saved: OllamaSettings[] = [];
  return {
    load: async () => state,
    save: async (next) => {
      state = next;
      saved.push(next);
    },
    saved,
  };
}

beforeEach(() => {
  resetOllamaSettingsState();
});

describe('getOllamaSettings / getConfiguredOllamaHost', () => {
  it('loads from the store once and caches', async () => {
    const store = fakeStore({ host: '10.0.0.5:11434', defaultModel: null, launchCli: null });
    configureOllamaSettings(store);
    expect(await getOllamaSettings()).toEqual({ host: '10.0.0.5:11434', defaultModel: null, launchCli: null });
    // The setting keeps what was typed; callers get a URL they can fetch.
    expect(await getConfiguredOllamaHost()).toBe('http://10.0.0.5:11434');
  });

  it('returns null host when nothing is configured — callers fall back to resolveOllamaBaseUrl()', async () => {
    configureOllamaSettings(fakeStore({ host: null, defaultModel: null, launchCli: null }));
    expect(await getConfiguredOllamaHost()).toBeNull();
  });
});

describe('setOllamaSettings', () => {
  it('keeps speed tests when another setting changes', async () => {
    const speedTests = { a: { digest: 'd', host: 'h', readPerSecond: 1, writePerSecond: 1, testedAt: 'x' } };
    configureOllamaSettings(fakeStore({ host: null, defaultModel: null, launchCli: null, speedTests }));
    expect((await setOllamaSettings({ defaultModel: 'a' })).speedTests).toEqual(speedTests);
  });

  it('changes only the fields present in the patch', async () => {
    const store = fakeStore({ host: 'old-host', defaultModel: 'old-model', launchCli: 'codex' });
    configureOllamaSettings(store);
    await getOllamaSettings(); // prime the cache

    const next = await setOllamaSettings({ host: 'new-host' });
    expect(next).toEqual({ host: 'new-host', defaultModel: 'old-model', launchCli: 'codex' });
    expect(store.saved).toEqual([{ host: 'new-host', defaultModel: 'old-model', launchCli: 'codex' }]);
  });

  it('the cache reflects a write without re-loading from the store', async () => {
    const store = fakeStore({ host: null, defaultModel: null, launchCli: null });
    configureOllamaSettings(store);
    await setOllamaSettings({ defaultModel: 'qwen3.5:14b', launchCli: 'claude' });
    expect(await getOllamaSettings()).toEqual({ host: null, defaultModel: 'qwen3.5:14b', launchCli: 'claude' });
  });
});
