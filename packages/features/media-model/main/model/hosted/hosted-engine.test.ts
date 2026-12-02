import { ModelGenerateRequestSchema, parseModelManifest, type ModelGenerateProgressEvent } from '@midnite/studio-shared';
import { describe, expect, it, vi } from 'vitest';

import { figureGlb } from '../asset-fixture';
import { createLlmCall } from '../engines';
import { memoryModelKit } from '../model-test-kit';
import { HostedModelError } from './hosted-client';

/**
 * Phase 103 Theme K — the hosted engine behind `ModelService.generate`: the request schema demands the
 * off-device acknowledgement, the result lands as an imported `asset` part, and a provider failure is an envelope.
 */

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64');

function request(overrides: Record<string, unknown> = {}) {
  return ModelGenerateRequestSchema.parse({
    generationId: 'g1',
    repoId: 'r1',
    project: 'props',
    prompt: 'a wooden chair',
    engine: { kind: 'hosted', provider: 'meshy', acknowledgedOffDevice: true },
    ...overrides,
  });
}

describe('hosted engine — request schema', () => {
  it('refuses a hosted engine without the off-device acknowledgement', () => {
    for (const engine of [{ kind: 'hosted', provider: 'meshy' }, { kind: 'hosted', provider: 'tripo', acknowledgedOffDevice: false }]) {
      expect(ModelGenerateRequestSchema.safeParse({ generationId: 'g', repoId: 'r', project: 'p', prompt: 'x', engine }).success).toBe(false);
    }
  });

  it('refuses an unknown provider and an over-long prompt', () => {
    const base = { generationId: 'g', repoId: 'r', project: 'p' };
    expect(ModelGenerateRequestSchema.safeParse({ ...base, prompt: 'x', engine: { kind: 'hosted', provider: 'rodin', acknowledgedOffDevice: true } }).success).toBe(false);
    expect(ModelGenerateRequestSchema.safeParse({ ...base, prompt: 'x'.repeat(601), engine: { kind: 'hosted', provider: 'meshy', acknowledgedOffDevice: true } }).success).toBe(false);
  });
});

describe('hosted engine — ModelService', () => {
  it('imports the provider’s .glb as an asset design with model.json naming the provider', async () => {
    const { glb } = figureGlb();
    const run = vi.fn(async () => ({ glb: new Uint8Array(glb), taskId: 'task-9' }));
    const events: ModelGenerateProgressEvent[] = [];
    const kit = memoryModelKit({ service: { hosted: { run }, emit: (e) => events.push(e) } });
    const result = await kit.service.generate(request({ image: { name: 'chair.png', mime: 'image/png', data: PNG } }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ provider: 'meshy', prompt: 'a wooden chair', image: expect.objectContaining({ mime: 'image/png' }) }), expect.anything());
    const stem = 'a-wooden-chair-meshy-20261003-141502';
    expect(result.value.primary).toBe(`${stem}/${stem}.obj`);
    expect(kit.files.has(`props/${stem}/${stem}.asset.glb`)).toBe(true);
    expect(kit.files.has(`props/${stem}/${stem}.ref.png`)).toBe(true);
    const manifestRaw = JSON.parse(kit.files.get(`props/${stem}/model.json`)!.toString('utf8'));
    expect(manifestRaw.hosted).toEqual({ provider: 'meshy', taskId: 'task-9' });
    expect(parseModelManifest(JSON.stringify(manifestRaw))?.agent.provider).toBe('hosted:meshy');
    expect(events.map((e) => e.stage ?? e.status)).toEqual(['remote', 'writing', 'succeeded']);
  });

  it('answers a provider failure as an envelope, with no files written', async () => {
    const kit = memoryModelKit({ service: { hosted: { run: async () => Promise.reject(new HostedModelError('payment', 'Meshy says your account has no credits left for this run.')) } } });
    const result = await kit.service.generate(request());
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('no credits') });
    expect(kit.files.size).toBe(0);
  });

  it('refuses when the build has no hosted engine (Midnite Gamer)', async () => {
    const kit = memoryModelKit();
    expect(await kit.service.generate(request())).toMatchObject({ ok: false, message: expect.stringContaining('not available') });
  });

  it('cancel aborts the run', async () => {
    let seen: AbortSignal | undefined;
    const kit = memoryModelKit({
      service: {
        hosted: {
          run: (_req, { signal }) => {
            seen = signal;
            return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new HostedModelError('cancelled', 'cancelled'))));
          },
        },
      },
    });
    const pending = kit.service.generate(request());
    await Promise.resolve();
    kit.service.cancel('g1');
    expect(await pending).toMatchObject({ ok: false, message: 'cancelled' });
    expect(seen?.aborted).toBe(true);
  });

  it('never reaches an LLM: the LLM seam refuses a hosted engine', async () => {
    const llm = createLlmCall({ ollama: { chat: vi.fn(), tags: vi.fn(), capabilities: vi.fn() }, runAgent: vi.fn() });
    const reply = await llm({ engine: { kind: 'hosted', provider: 'tripo', acknowledgedOffDevice: true }, repoId: 'r', prompt: 'x', signal: new AbortController().signal, json: false });
    expect(reply.ok).toBe(false);
  });
});
