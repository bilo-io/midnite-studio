import { describe, expect, it } from 'vitest';

import {
  codingTurnSeconds,
  ollamaModelFit,
  parseParameterSize,
  suggestOllamaModel,
  type OllamaSuggestionCandidate,
} from './ollama-fit';

const GIB = 1024 ** 3;

describe('ollamaModelFit', () => {
  it('sorts models on a 24 GB Mac, whose GPU gets under 18 GB', () => {
    expect(ollamaModelFit(9.5e9, 24 * GIB)).toBe('fits');
    expect(ollamaModelFit(16e9, 24 * GIB)).toBe('tight');
    expect(ollamaModelFit(36e9, 24 * GIB)).toBe('too-big');
  });

  it('follows the memory of the Mac', () => {
    expect(ollamaModelFit(36e9, 64 * GIB)).toBe('fits');
    expect(ollamaModelFit(9.5e9, 8 * GIB)).toBe('too-big');
  });
});

describe('parseParameterSize', () => {
  it('reads Ollama sizes and gives 0 for anything else', () => {
    expect(parseParameterSize('8.1B')).toBe(8.1e9);
    expect(parseParameterSize('137M')).toBe(137e6);
    expect(parseParameterSize(undefined)).toBe(0);
    expect(parseParameterSize('big')).toBe(0);
  });
});

describe('suggestOllamaModel', () => {
  const model = (name: string, over: Partial<OllamaSuggestionCandidate> = {}): OllamaSuggestionCandidate => ({
    name,
    fit: 'fits',
    capabilities: ['completion', 'tools'],
    contextLength: 262144,
    parameterSize: '4B',
    speed: { readPerSecond: 1000, writePerSecond: 50 },
    ...over,
  });

  it('picks the largest model that answers in time, over a smaller and a slower one', () => {
    // Measured on a 24 GB M5.
    const out = suggestOllamaModel([
      model('qwen3.5:4b', { parameterSize: '4.5B', speed: { readPerSecond: 1300, writePerSecond: 24 } }),
      model('gemma4:12b', { parameterSize: '12.4B', speed: { readPerSecond: 412, writePerSecond: 25 } }),
      model('gemma4:latest', { parameterSize: '8.1B', speed: { readPerSecond: 1720, writePerSecond: 62 } }),
      model('tiny', { parameterSize: '600M', speed: { readPerSecond: 9000, writePerSecond: 200 } }),
    ]);
    expect(out?.name).toBe('gemma4:latest');
    expect(out?.turnSeconds).toBeCloseTo(codingTurnSeconds({ readPerSecond: 1720, writePerSecond: 62 }));
  });

  it('falls back to the fastest when none answers in time', () => {
    expect(
      suggestOllamaModel([
        model('big', { parameterSize: '20B', speed: { readPerSecond: 100, writePerSecond: 5 } }),
        model('small', { speed: { readPerSecond: 300, writePerSecond: 10 } }),
      ])?.name,
    ).toBe('small');
  });

  it('never suggests a model that is untested, too big, without tools or short of context', () => {
    expect(
      suggestOllamaModel([
        model('untested', { speed: null }),
        model('too-big', { fit: 'too-big' }),
        model('no-tools', { capabilities: ['completion'] }),
        model('short', { contextLength: 8192 }),
      ]),
    ).toBeNull();
  });

  it('takes a tight model only when nothing fits with room to spare', () => {
    const tight = model('tight', { fit: 'tight', parameterSize: '20B' });
    expect(suggestOllamaModel([tight, model('roomy')])?.name).toBe('roomy');
    expect(suggestOllamaModel([tight])?.name).toBe('tight');
  });

  it('works on speed alone when the memory of the machine is unknown', () => {
    expect(suggestOllamaModel([model('remote', { fit: null })])?.name).toBe('remote');
  });
});
