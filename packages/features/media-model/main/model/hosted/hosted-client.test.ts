import { describe, expect, it, vi } from 'vitest';

import { createHostedClient, HostedModelError, type HostedClientDeps } from './hosted-client';

/** A minimal valid-looking `.glb`: the `glTF` magic and a header. */
const GLB = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 12, 0, 0, 0]);
const KEY = 'sk-test-secret-key';

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

/** A fake provider: routes by `METHOD path`, records every call. */
function fakeServer(routes: Record<string, (call: Call) => Response | Promise<Response>>) {
  const calls: Call[] = [];
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const call: Call = { url: input, method: init?.method ?? 'GET', headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body };
    calls.push(call);
    const handler = routes[`${call.method} ${url.origin}${url.pathname}`];
    if (!handler) return new Response('not found', { status: 404 });
    return handler(call);
  });
  return { fetch, calls };
}

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
const glb = () => new Response(GLB, { status: 200, headers: { 'content-length': String(GLB.byteLength) } });

function client(fetch: HostedClientDeps['fetch'], extra: Partial<HostedClientDeps> = {}) {
  return createHostedClient({ readKey: async () => KEY, fetch, sleep: async () => undefined, pollIntervalMs: 1, ...extra });
}

const signal = () => new AbortController().signal;
const PNG = { data: Buffer.from([0x89, 0x50, 0x4e, 0x47]), mime: 'image/png' };

describe('hosted client — Meshy', () => {
  it('runs image-to-3D: create, poll, download, with the key only on the API origin', async () => {
    let polls = 0;
    const server = fakeServer({
      'POST https://api.meshy.ai/openapi/v1/image-to-3d': () => json({ result: 'task-1' }),
      'GET https://api.meshy.ai/openapi/v1/image-to-3d/task-1': () =>
        json(++polls < 2 ? { status: 'IN_PROGRESS', progress: 40 } : { status: 'SUCCEEDED', progress: 100, model_urls: { glb: 'https://assets.meshy.ai/x/model.glb?sig=1' } }),
      'GET https://assets.meshy.ai/x/model.glb': () => glb(),
    });
    const stages: string[] = [];
    const result = await client(server.fetch).run({ provider: 'meshy', prompt: '', image: PNG }, { signal: signal(), onProgress: (p) => stages.push(p.stage) });
    expect(result.taskId).toBe('task-1');
    expect([...result.glb]).toEqual([...GLB]);
    const create = server.calls[0]!;
    expect(JSON.parse(create.body as string)).toMatchObject({ image_url: `data:image/png;base64,${PNG.data.toString('base64')}`, should_texture: true });
    for (const call of server.calls) {
      const onApi = new URL(call.url).host === 'api.meshy.ai';
      expect(call.headers.Authorization === `Bearer ${KEY}`).toBe(onApi);
      expect(JSON.stringify(call.headers).includes(KEY)).toBe(onApi);
    }
    expect(stages).toEqual(['uploading', 'queued', 'generating', 'downloading']);
  });

  it('runs text-to-3D as a preview and then a refine', async () => {
    const server = fakeServer({
      'POST https://api.meshy.ai/openapi/v2/text-to-3d': (call) => json({ result: JSON.parse(call.body as string).mode === 'preview' ? 'prev' : 'ref' }),
      'GET https://api.meshy.ai/openapi/v2/text-to-3d/prev': () => json({ status: 'SUCCEEDED', model_urls: { glb: 'https://assets.meshy.ai/p.glb' } }),
      'GET https://api.meshy.ai/openapi/v2/text-to-3d/ref': () => json({ status: 'SUCCEEDED', model_urls: { glb: 'https://assets.meshy.ai/r.glb' } }),
      'GET https://assets.meshy.ai/r.glb': () => glb(),
    });
    const result = await client(server.fetch).run({ provider: 'meshy', prompt: 'a red fox' }, { signal: signal() });
    expect(result.taskId).toBe('ref');
    const bodies = server.calls.filter((c) => c.method === 'POST').map((c) => JSON.parse(c.body as string));
    expect(bodies).toEqual([
      { mode: 'preview', prompt: 'a red fox' },
      { mode: 'refine', preview_task_id: 'prev', enable_pbr: true },
    ]);
    expect(server.calls.some((c) => c.url.includes('p.glb'))).toBe(false);
  });

  it('surfaces a failed task with the provider message', async () => {
    const server = fakeServer({
      'POST https://api.meshy.ai/openapi/v1/image-to-3d': () => json({ result: 't' }),
      'GET https://api.meshy.ai/openapi/v1/image-to-3d/t': () => json({ status: 'FAILED', task_error: { message: 'no object found' } }),
    });
    await expect(client(server.fetch).run({ provider: 'meshy', prompt: '', image: PNG }, { signal: signal() })).rejects.toThrow(/no object found/);
  });

  it('refuses a picture type the provider does not take, before any request', async () => {
    const server = fakeServer({});
    await expect(client(server.fetch).run({ provider: 'meshy', prompt: '', image: { data: PNG.data, mime: 'image/webp' } }, { signal: signal() })).rejects.toMatchObject({ kind: 'unsupported' });
    expect(server.calls).toHaveLength(0);
  });
});

describe('hosted client — Tripo', () => {
  it('uploads the picture, creates an image_to_model task and downloads the PBR model', async () => {
    const server = fakeServer({
      'POST https://api.tripo3d.ai/v2/openapi/upload': () => json({ code: 0, data: { image_token: 'tok-1' } }),
      'POST https://api.tripo3d.ai/v2/openapi/task': () => json({ code: 0, data: { task_id: 'tr-1' } }),
      'GET https://api.tripo3d.ai/v2/openapi/task/tr-1': () => json({ code: 0, data: { status: 'success', output: { pbr_model: 'https://tripo-data.rg1.data.tripo3d.com/m.glb' } } }),
      'GET https://tripo-data.rg1.data.tripo3d.com/m.glb': () => glb(),
    });
    const result = await client(server.fetch).run({ provider: 'tripo', prompt: '', image: PNG }, { signal: signal() });
    expect(result.taskId).toBe('tr-1');
    expect(server.calls[0]!.body).toBeInstanceOf(FormData);
    expect(JSON.parse(server.calls[1]!.body as string)).toEqual({ type: 'image_to_model', file: { type: 'png', file_token: 'tok-1' }, texture: true, pbr: true });
    const download = server.calls.at(-1)!;
    expect(download.headers.Authorization).toBeUndefined();
  });

  it('creates a text_to_model task for a prompt', async () => {
    const server = fakeServer({
      'POST https://api.tripo3d.ai/v2/openapi/task': () => json({ code: 0, data: { task_id: 'tt' } }),
      'GET https://api.tripo3d.ai/v2/openapi/task/tt': () => json({ code: 0, data: { status: 'success', output: { model: 'https://cdn.tripo3d.ai/m.glb' } } }),
      'GET https://cdn.tripo3d.ai/m.glb': () => glb(),
    });
    await client(server.fetch).run({ provider: 'tripo', prompt: 'a lamp' }, { signal: signal() });
    expect(JSON.parse(server.calls[0]!.body as string)).toMatchObject({ type: 'text_to_model', prompt: 'a lamp' });
  });

  it('treats a non-zero code as a refusal', async () => {
    const server = fakeServer({ 'POST https://api.tripo3d.ai/v2/openapi/task': () => json({ code: 2010, message: 'insufficient credit' }) });
    await expect(client(server.fetch).run({ provider: 'tripo', prompt: 'x' }, { signal: signal() })).rejects.toThrow(/insufficient credit/);
  });
});

describe('hosted client — guards', () => {
  it('refuses with no key and sends nothing', async () => {
    const server = fakeServer({});
    const c = client(server.fetch, { readKey: async () => '  ' });
    await expect(c.run({ provider: 'meshy', prompt: 'x' }, { signal: signal() })).rejects.toMatchObject({ kind: 'no-key' });
    expect(await c.hasKey('meshy')).toBe(false);
    expect(server.calls).toHaveLength(0);
  });

  it('maps 401 and 402 to plain messages that never carry the key', async () => {
    for (const [status, kind] of [
      [401, 'unauthorized'],
      [402, 'payment'],
    ] as const) {
      const server = fakeServer({ 'POST https://api.meshy.ai/openapi/v2/text-to-3d': () => json({}, status) });
      const error = await client(server.fetch)
        .run({ provider: 'meshy', prompt: 'x' }, { signal: signal() })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(HostedModelError);
      expect((error as HostedModelError).kind).toBe(kind);
      expect((error as Error).message).not.toContain(KEY);
    }
  });

  it('will not follow a download link off the provider’s hosts or over http', async () => {
    for (const link of ['https://evil.example.com/m.glb', 'http://assets.meshy.ai/m.glb', 'https://meshy.ai.evil.com/m.glb']) {
      const server = fakeServer({
        'POST https://api.meshy.ai/openapi/v1/image-to-3d': () => json({ result: 't' }),
        'GET https://api.meshy.ai/openapi/v1/image-to-3d/t': () => json({ status: 'SUCCEEDED', model_urls: { glb: link } }),
      });
      await expect(client(server.fetch).run({ provider: 'meshy', prompt: '', image: PNG }, { signal: signal() })).rejects.toMatchObject({ kind: 'bad-response' });
      expect(server.calls.every((c) => new URL(c.url).host === 'api.meshy.ai')).toBe(true);
    }
  });

  it('refuses an oversize or non-glb download', async () => {
    const base = {
      'POST https://api.meshy.ai/openapi/v1/image-to-3d': () => json({ result: 't' }),
      'GET https://api.meshy.ai/openapi/v1/image-to-3d/t': () => json({ status: 'SUCCEEDED', model_urls: { glb: 'https://assets.meshy.ai/m.glb' } }),
    };
    const big = fakeServer({ ...base, 'GET https://assets.meshy.ai/m.glb': () => new Response(GLB, { headers: { 'content-length': '999999' } }) });
    await expect(client(big.fetch, { maxBytes: 100 }).run({ provider: 'meshy', prompt: '', image: PNG }, { signal: signal() })).rejects.toMatchObject({ kind: 'oversize' });
    const unlabelled = fakeServer({ ...base, 'GET https://assets.meshy.ai/m.glb': () => new Response(new Uint8Array(500)) });
    await expect(client(unlabelled.fetch, { maxBytes: 100 }).run({ provider: 'meshy', prompt: '', image: PNG }, { signal: signal() })).rejects.toMatchObject({ kind: 'oversize' });
    const html = fakeServer({ ...base, 'GET https://assets.meshy.ai/m.glb': () => new Response('<html>nope</html>') });
    await expect(client(html.fetch).run({ provider: 'meshy', prompt: '', image: PNG }, { signal: signal() })).rejects.toMatchObject({ kind: 'bad-response' });
  });

  it('gives up when the run outlasts its budget', async () => {
    let t = 0;
    const server = fakeServer({
      'POST https://api.meshy.ai/openapi/v2/text-to-3d': () => json({ result: 'slow' }),
      'GET https://api.meshy.ai/openapi/v2/text-to-3d/slow': () => json({ status: 'PENDING' }),
    });
    const c = client(server.fetch, { timeoutMs: 10, now: () => (t += 4) });
    await expect(c.run({ provider: 'meshy', prompt: 'x' }, { signal: signal() })).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('stops polling when cancelled', async () => {
    const controller = new AbortController();
    const server = fakeServer({
      'POST https://api.meshy.ai/openapi/v2/text-to-3d': () => json({ result: 'c' }),
      'GET https://api.meshy.ai/openapi/v2/text-to-3d/c': () => {
        controller.abort();
        return json({ status: 'IN_PROGRESS' });
      },
    });
    const c = createHostedClient({ readKey: async () => KEY, fetch: server.fetch, pollIntervalMs: 1 });
    await expect(c.run({ provider: 'meshy', prompt: 'x' }, { signal: controller.signal })).rejects.toMatchObject({ kind: 'cancelled' });
  });
});
