import { describe, expect, it } from 'vitest';

import { resolveAgentIcon, resolveLocalModelIcon } from './index';

describe('resolveLocalModelIcon', () => {
  it.each([
    ['qwen3:14b', 'SiQwen'],
    ['qwq:32b', 'SiQwen'],
    ['llama3.2:latest', 'SiMeta'],
    ['codellama:7b', 'SiMeta'],
    ['deepseek-r1:8b', 'SiDeepseek'],
    ['gemma3:4b', 'SiGooglegemini'],
    ['mistral:7b', 'SiMistralai'],
    ['devstral:latest', 'SiMistralai'],
    ['gpt-oss:20b', 'codex'],
    ['nemotron:latest', 'SiNvidia'],
    ['claude-3-5-sonnet', 'SiAnthropic'],
    ['hf.co/user/qwen2.5-coder:7b', 'SiQwen'],
    ['some-custom-model:latest', 'SiOllama'],
    ['', 'SiOllama'],
  ])('maps %s to %s', (modelName, expectedIcon) => {
    const visual = resolveLocalModelIcon(modelName);
    expect(visual.icon).toBe(expectedIcon);
    expect(resolveAgentIcon({ id: 'ollama', icon: visual.icon })).toBeDefined();
  });

  it('uses the theme-aware foreground token instead of hardcoded #F5F5F5 for monochrome marks', () => {
    for (const modelName of ['some-custom-model:latest', '', 'gpt-oss:20b', 'openai/gpt-oss:20b']) {
      const visual = resolveLocalModelIcon(modelName);
      expect(visual.accent).toBe('hsl(var(--foreground))');
      expect(visual.accent.toUpperCase()).not.toBe('#F5F5F5');
    }
  });
});
