import { describe, expect, it } from 'vitest';

import { OLLAMA_LAUNCH_CLI_IDS, OLLAMA_LAUNCH_CLI_LABELS, ollamaOpenArgs } from './ollama-launch-cli';

describe('ollamaOpenArgs', () => {
  it('chats without a CLI and launches with one', () => {
    expect(ollamaOpenArgs(null, null)).toEqual([]);
    expect(ollamaOpenArgs('qwen3:14b', null)).toEqual(['run', 'qwen3:14b']);
    expect(ollamaOpenArgs('qwen3:14b', 'claude')).toEqual(['launch', 'claude', '--model', 'qwen3:14b']);
    expect(ollamaOpenArgs(null, 'codex')).toEqual(['launch', 'codex']);
  });

  it('leaves a registry path bare and quotes anything a shell would act on', () => {
    expect(ollamaOpenArgs('hf.co/org/Model-GGUF:Q4_K_M', null)[1]).toBe('hf.co/org/Model-GGUF:Q4_K_M');
    expect(ollamaOpenArgs("x; rm -rf ~ '", null)[1]).toBe(`'x; rm -rf ~ '\\'''`);
  });

  it('labels every CLI', () => {
    expect(Object.keys(OLLAMA_LAUNCH_CLI_LABELS).sort()).toEqual([...OLLAMA_LAUNCH_CLI_IDS].sort());
  });
});
