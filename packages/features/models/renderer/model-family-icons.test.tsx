import { render } from '@testing-library/react';
import { SiDeepseek, SiMeta, SiNvidia, SiOllama } from 'react-icons/si';
import { describe, expect, it } from 'vitest';

import {
  GemmaIcon,
  KimiIcon,
  MiniMaxIcon,
  MistralIcon,
  ModelFamilyMark,
  QwenIcon,
  resolveModelFamilyIcon,
} from './model-family-icons';

describe('resolveModelFamilyIcon', () => {
  it.each([
    ['gemma3:4b', GemmaIcon],
    ['embeddinggemma:latest', GemmaIcon],
    ['kimi-k2:1t-cloud', KimiIcon],
    ['qwen2.5-coder:7b', QwenIcon],
    ['hf.co/unsloth/Qwen3-8B-GGUF:Q4_K_M', QwenIcon],
    ['qwq:32b', QwenIcon],
    ['minimax-m2:cloud', MiniMaxIcon],
    ['devstral:24b', MistralIcon],
    ['mixtral:8x7b', MistralIcon],
    ['deepseek-r1:8b', SiDeepseek],
    ['nemotron-mini', SiNvidia],
    ['llama3.2:3b', SiMeta],
    ['codellama', SiMeta],
    ['nomic-embed-text', SiOllama],
  ])('%s', (name, mark) => {
    expect(resolveModelFamilyIcon(name)).toBe(mark);
  });
});

describe('ModelFamilyMark', () => {
  it('gives each gradient mark its own gradient id', () => {
    const { container } = render(
      <>
        <ModelFamilyMark name="gemma3" />
        <ModelFamilyMark name="gemma2" />
      </>,
    );
    const ids = Array.from(container.querySelectorAll('linearGradient')).map((g) => g.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });
});
