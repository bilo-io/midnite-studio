import { randomUUID } from 'node:crypto';
import { cpus, totalmem } from 'node:os';

import type { OllamaMachine, OllamaSpeedTest } from '@midnite/studio-shared';

import { ollamaMeasure, ollamaTags } from './client';
import { recordOllamaSpeedTest } from './settings-service';

/** Long enough for a model that is slow to load from disk. */
const TIMEOUT_MS = 180_000;

/** About 2,500 tokens: enough for a steady reading speed, short enough to finish in seconds. */
const SAMPLE = 'export function add(a: number, b: number): number { return a + b; }\n'.repeat(110);

/** This Mac, or `null` when the models run on another host. */
export function readOllamaMachine(baseUrl: string): OllamaMachine | null {
  if (!isLoopback(baseUrl)) return null;
  return { chip: cpus()[0]?.model.trim() ?? 'Unknown chip', totalMemory: totalmem() };
}

function isLoopback(baseUrl: string): boolean {
  try {
    const { hostname } = new URL(baseUrl);
    // 0.0.0.0 is what `OLLAMA_HOST` holds on a Mac that serves its network.
    return /^(?:localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[::1?\])$/.test(hostname);
  } catch {
    return false;
  }
}

let running: string | null = null;

/** Measure `model` on `host` and keep the result. One at a time: two at once would slow each other down. */
export async function testOllamaSpeed(model: string, host: string): Promise<OllamaSpeedTest> {
  if (running) throw new Error(`Wait for the speed test of ${running} to finish.`);
  running = model;
  try {
    const digest = (await ollamaTags({ baseUrl: host })).find((m) => m.name === model)?.digest;
    if (!digest) throw new Error(`${model} is not installed.`);
    // The leading id keeps Ollama from answering out of its prompt cache on a repeat run.
    const prompt = `${randomUUID()}\n${SAMPLE}\nExplain in detail what this code does and how you would test it.`;
    const speed = await ollamaMeasure(model, prompt, { baseUrl: host, timeoutMs: TIMEOUT_MS });
    const result: OllamaSpeedTest = { ...speed, digest, host, testedAt: new Date().toISOString() };
    await recordOllamaSpeedTest(model, result);
    return result;
  } finally {
    running = null;
  }
}
