import { describe, expect, it } from 'vitest';

import type { OllamaAppState } from './ollama';
import { shortLaunchContext } from './ollama-launch-context';

const app = (contextLength: number | null, autoContextCeiling?: number): OllamaAppState => ({
  installed: true,
  running: true,
  reason: null,
  config: {
    exposeToNetwork: false,
    allowBrowserOrigins: false,
    modelsDir: null,
    contextLength,
    cloudDisabled: false,
    autoUpdate: true,
  },
  ...(autoContextCeiling ? { autoContextCeiling } : {}),
});
const detail = (parameters?: string, contextLength = 262144) => ({ parameters, contextLength });
const base = { model: 'qwen3.5:4b', detail: detail(), app: app(null, 32768), host: null };

describe('shortLaunchContext', () => {
  it("reports the app's setting, or the most Auto can give on this Mac", () => {
    expect(shortLaunchContext(base)).toEqual({ tokens: 32768, cause: 'app-auto' });
    expect(shortLaunchContext({ ...base, model: null, detail: null })).toEqual({ tokens: 32768, cause: 'app-auto' });
    expect(shortLaunchContext({ ...base, app: app(4096, 32768) })).toEqual({ tokens: 4096, cause: 'app-setting' });
    expect(shortLaunchContext({ ...base, app: app(65536, 32768) })).toBeNull();
  });

  it("puts the model's own num_ctx ahead of the app, and its limit ahead of both", () => {
    expect(shortLaunchContext({ ...base, detail: detail('num_ctx 65536') })).toBeNull();
    expect(shortLaunchContext({ ...base, app: app(65536), detail: detail('num_ctx 8192') })).toEqual({
      tokens: 8192,
      cause: 'model-setting',
    });
    expect(shortLaunchContext({ ...base, app: app(65536), detail: detail('num_ctx 65536', 8192) })).toEqual({
      tokens: 8192,
      cause: 'model-limit',
    });
  });

  it('stays quiet when it cannot know', () => {
    expect(shortLaunchContext({ ...base, model: 'qwen3-coder:480b-cloud' })).toBeNull();
    expect(shortLaunchContext({ ...base, app: app(null) })).toBeNull();
    expect(shortLaunchContext({ ...base, app: null })).toBeNull();
    // The app's settings describe this Mac's server only.
    expect(shortLaunchContext({ ...base, host: '10.0.0.5:11434' })).toBeNull();
    expect(shortLaunchContext({ ...base, host: '127.0.0.1:11555' })).toBeNull();
    expect(shortLaunchContext({ ...base, host: 'http://localhost:11434/' })).not.toBeNull();
  });
});
