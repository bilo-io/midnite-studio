import { HOSTED_MODEL_MAX_BYTES, HOSTED_MODEL_PROVIDER_INFO, HOSTED_MODEL_TIMEOUT_MS, type HostedModelProvider } from '@midnite/studio-shared';
import { guardedFetchFor } from '@midnite/studio-runtime';
import { z } from 'zod';

/**
 * Tier 2, hosted image/text-to-3D (Phase 103 Theme K): Meshy's and Tripo's public task APIs, with the user's
 * own key (BYOK — there is no default, and the tier is off until the user switches it on).
 *
 * - **The key stays here.** `readKey` is injected by the host (the vault); it is read per run, held in no
 *   field, and put in exactly one place: the `Authorization` header of a request to the provider's API origin.
 *   The finished model's signed URL is fetched with no credentials, over https, from the provider's own hosts
 *   only. No error, log line or result carries the key.
 * - **Task, poll, download.** Both providers answer a create with a task id; the client polls it (bounded by
 *   {@link HOSTED_MODEL_TIMEOUT_MS} and the caller's abort signal) and downloads the `.glb` when it succeeds,
 *   capped at {@link HOSTED_MODEL_MAX_BYTES}.
 * - **Egress.** Every request goes through the guarded fetch under `media-model`, whose registry entries name
 *   `api.meshy.ai`, `*.meshy.ai`, `api.tripo3d.ai`, `*.tripo3d.ai` and `*.tripo3d.com`.
 *
 * The request and response shapes follow each provider's published API reference; no real key has been run
 * through them in CI, so `hosted-client.test.ts` pins them against a fake server.
 */

export type HostedErrorKind = 'no-key' | 'unauthorized' | 'payment' | 'rate-limited' | 'refused' | 'failed' | 'timeout' | 'cancelled' | 'network' | 'bad-response' | 'oversize' | 'unsupported';

export class HostedModelError extends Error {
  constructor(
    readonly kind: HostedErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'HostedModelError';
  }
}

export type HostedImage = { data: Buffer; mime: string };

export type HostedRunRequest = {
  provider: HostedModelProvider;
  /** The text prompt — the whole request for text-to-3D; unused by an image run beyond the model's name. */
  prompt: string;
  image?: HostedImage;
};

/** 0..1 over the whole run, plus the provider's own task id once there is one. */
export type HostedProgress = { stage: 'uploading' | 'queued' | 'generating' | 'refining' | 'downloading'; fraction?: number };

export type HostedRunResult = { glb: Uint8Array; taskId: string };

export type HostedClientDeps = {
  /** The user's key for a provider from the vault, or null when unset. Never logged, never returned. */
  readKey: (provider: HostedModelProvider) => Promise<string | null>;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  /** Waits between polls; injected so tests do not sleep. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  pollIntervalMs?: number;
  /** The whole run's budget. */
  timeoutMs?: number;
  requestTimeoutMs?: number;
  maxBytes?: number;
  now?: () => number;
};

export type HostedClient = {
  hasKey: (provider: HostedModelProvider) => Promise<boolean>;
  run: (req: HostedRunRequest, opts: { signal: AbortSignal; onProgress?: (progress: HostedProgress) => void }) => Promise<HostedRunResult>;
};

const REQUEST_TIMEOUT_MS = 30_000;
const POLL_INTERVAL_MS = 5_000;

/** Pictures each provider takes; anything else is refused before a byte leaves. */
const IMAGE_TYPES: Record<HostedModelProvider, Record<string, string>> = {
  meshy: { 'image/png': 'png', 'image/jpeg': 'jpg' },
  tripo: { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' },
};

const defaultSleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new HostedModelError('cancelled', 'cancelled'));
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new HostedModelError('cancelled', 'cancelled'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });

// --- provider response shapes (only what is read) --------------------------------

const MeshyCreate = z.object({ result: z.string().min(1).max(200) }).passthrough();
const MeshyTask = z
  .object({
    id: z.string().optional(),
    status: z.string(),
    progress: z.number().optional(),
    model_urls: z.object({ glb: z.string().optional() }).passthrough().nullish(),
    task_error: z.object({ message: z.string().optional() }).passthrough().nullish(),
  })
  .passthrough();

const TripoEnvelope = z.object({ code: z.number(), message: z.string().optional(), data: z.unknown().optional() }).passthrough();
const TripoUpload = z.object({ image_token: z.string().min(1).max(500) }).passthrough();
const TripoCreate = z.object({ task_id: z.string().min(1).max(200) }).passthrough();
const TripoTask = z
  .object({
    status: z.string(),
    progress: z.number().optional(),
    output: z.object({ model: z.string().optional(), pbr_model: z.string().optional(), base_model: z.string().optional() }).passthrough().nullish(),
  })
  .passthrough();

/** A provider task's state, normalised. */
type TaskState = { done: false; fraction?: number } | { done: true; ok: true; url: string } | { done: true; ok: false; message: string };

/** The body, stopped as soon as it passes `maxBytes` — a missing or lying `content-length` cannot make it read more. */
async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
  const oversize = () => new HostedModelError('oversize', 'The model is larger than the library accepts.');
  const reader = response.body?.getReader();
  if (!reader) {
    const all = new Uint8Array(await response.arrayBuffer());
    if (all.byteLength > maxBytes) throw oversize();
    return all;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw oversize();
    }
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export function createHostedClient(deps: HostedClientDeps): HostedClient {
  // Through the egress registry (`media-model`'s Meshy and Tripo entries), like every other main-side request.
  const doFetch = deps.fetch ?? guardedFetchFor('media-model');
  const sleep = deps.sleep ?? defaultSleep;
  const pollMs = deps.pollIntervalMs ?? POLL_INTERVAL_MS;
  const budgetMs = deps.timeoutMs ?? HOSTED_MODEL_TIMEOUT_MS;
  const requestMs = deps.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
  const maxBytes = deps.maxBytes ?? HOSTED_MODEL_MAX_BYTES;
  const now = deps.now ?? (() => Date.now());

  async function key(provider: HostedModelProvider): Promise<string> {
    let value: string | null = null;
    try {
      value = await deps.readKey(provider);
    } catch {
      value = null;
    }
    const trimmed = value?.trim();
    if (!trimmed) throw new HostedModelError('no-key', `Add your ${HOSTED_MODEL_PROVIDER_INFO[provider].label} API key first.`);
    return trimmed;
  }

  async function send(url: string, init: RequestInit, signal: AbortSignal, label: string): Promise<Response> {
    if (signal.aborted) throw new HostedModelError('cancelled', 'cancelled');
    const timer = AbortSignal.timeout(requestMs);
    try {
      return await doFetch(url, { ...init, redirect: 'error', signal: AbortSignal.any([signal, timer]) });
    } catch {
      if (signal.aborted) throw new HostedModelError('cancelled', 'cancelled');
      if (timer.aborted) throw new HostedModelError('timeout', `${label} took too long to answer.`);
      throw new HostedModelError('network', `${label} could not be reached.`);
    }
  }

  /** An API call: the one place the key is attached, and only to the provider's API origin over https. */
  async function api(provider: HostedModelProvider, path: string, init: { method?: string; body?: FormData; json?: unknown }, signal: AbortSignal): Promise<unknown> {
    const { apiOrigin, label } = HOSTED_MODEL_PROVIDER_INFO[provider];
    const url = new URL(path, apiOrigin);
    if (url.origin !== apiOrigin) throw new HostedModelError('bad-response', `Refused to send the key off ${new URL(apiOrigin).host}.`);
    const headers: Record<string, string> = { Authorization: `Bearer ${await key(provider)}`, Accept: 'application/json' };
    let body: FormData | string | undefined = init.body;
    if (init.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(init.json);
    }
    const response = await send(url.toString(), { method: init.method ?? 'GET', headers, ...(body !== undefined ? { body } : {}) }, signal, label);
    switch (response.status) {
      case 401:
        throw new HostedModelError('unauthorized', `${label} did not accept your API key. Check it and paste it again.`);
      case 402:
        throw new HostedModelError('payment', `${label} says your account has no credits left for this run.`);
      case 403:
        throw new HostedModelError('refused', `${label} refused the request.`);
      case 429:
        throw new HostedModelError('rate-limited', `${label} is rate limiting requests. Try again shortly.`);
    }
    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      throw new HostedModelError('bad-response', `${label} sent something unreadable (${response.status}).`);
    }
    if (!response.ok) {
      const message = z.object({ message: z.string() }).passthrough().safeParse(parsed);
      throw new HostedModelError('failed', `${label} answered ${response.status}${message.success ? `: ${message.data.message.slice(0, 300)}` : '.'}`);
    }
    return parsed;
  }

  /** Tripo wraps every answer in `{code, data}`; a non-zero code is a refusal. */
  function tripoData<T>(raw: unknown, schema: z.ZodType<T>): T {
    const envelope = TripoEnvelope.safeParse(raw);
    if (!envelope.success) throw new HostedModelError('bad-response', 'Tripo sent something unreadable.');
    if (envelope.data.code !== 0) throw new HostedModelError('failed', `Tripo refused the request${envelope.data.message ? `: ${envelope.data.message.slice(0, 300)}` : '.'}`);
    const data = schema.safeParse(envelope.data.data);
    if (!data.success) throw new HostedModelError('bad-response', 'Tripo sent something unreadable.');
    return data.data;
  }

  function meshyState(raw: unknown): TaskState {
    const task = MeshyTask.safeParse(raw);
    if (!task.success) throw new HostedModelError('bad-response', 'Meshy sent something unreadable.');
    const { status, progress, model_urls, task_error } = task.data;
    if (status === 'SUCCEEDED') {
      if (!model_urls?.glb) throw new HostedModelError('bad-response', 'Meshy finished without a .glb.');
      return { done: true, ok: true, url: model_urls.glb };
    }
    if (status === 'FAILED' || status === 'CANCELED' || status === 'EXPIRED') {
      return { done: true, ok: false, message: `Meshy could not build the model${task_error?.message ? `: ${task_error.message.slice(0, 300)}` : ` (${status.toLowerCase()}).`}` };
    }
    return { done: false, ...(progress !== undefined ? { fraction: Math.min(1, Math.max(0, progress / 100)) } : {}) };
  }

  function tripoState(raw: unknown): TaskState {
    const task = tripoData(raw, TripoTask);
    if (task.status === 'success') {
      const url = task.output?.pbr_model ?? task.output?.model ?? task.output?.base_model;
      if (!url) throw new HostedModelError('bad-response', 'Tripo finished without a model.');
      return { done: true, ok: true, url };
    }
    if (['failed', 'cancelled', 'banned', 'expired', 'unknown'].includes(task.status)) {
      return { done: true, ok: false, message: `Tripo could not build the model (${task.status}).` };
    }
    return { done: false, ...(task.progress !== undefined ? { fraction: Math.min(1, Math.max(0, task.progress / 100)) } : {}) };
  }

  /** Polls a task until it settles, the run's budget runs out, or the caller cancels. */
  async function poll(read: () => Promise<TaskState>, deadline: number, signal: AbortSignal, onFraction: (fraction: number | undefined) => void): Promise<string> {
    for (;;) {
      const state = await read();
      if (state.done) {
        if (!state.ok) throw new HostedModelError('failed', state.message);
        return state.url;
      }
      onFraction(state.fraction);
      if (now() >= deadline) throw new HostedModelError('timeout', 'The hosted run took too long and was given up on.');
      await sleep(pollMs, signal);
    }
  }

  async function download(provider: HostedModelProvider, link: string, signal: AbortSignal): Promise<Uint8Array> {
    const { label, downloadHostSuffixes } = HOSTED_MODEL_PROVIDER_INFO[provider];
    let url: URL;
    try {
      url = new URL(link);
    } catch {
      throw new HostedModelError('bad-response', `${label} sent a download link the app will not follow.`);
    }
    const host = url.hostname.toLowerCase();
    const allowed = downloadHostSuffixes.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
    if (url.protocol !== 'https:' || !allowed) throw new HostedModelError('bad-response', `${label} sent a download link the app will not follow.`);
    // No credentials: the link is signed, and the key belongs to the API origin alone.
    const response = await send(url.toString(), { headers: { Accept: 'model/gltf-binary,*/*' } }, signal, label);
    if (!response.ok) throw new HostedModelError('failed', `The download failed (${response.status}).`);
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) throw new HostedModelError('oversize', 'The model is larger than the library accepts.');
    const bytes = await readCapped(response, maxBytes);
    // glTF binary starts with the ASCII magic `glTF`.
    if (bytes.byteLength < 12 || bytes[0] !== 0x67 || bytes[1] !== 0x6c || bytes[2] !== 0x54 || bytes[3] !== 0x46) {
      throw new HostedModelError('bad-response', `${label} did not send a .glb.`);
    }
    return bytes;
  }

  async function runMeshy(req: HostedRunRequest, signal: AbortSignal, deadline: number, report: (p: HostedProgress) => void): Promise<HostedRunResult> {
    if (req.image) {
      const ext = IMAGE_TYPES.meshy[req.image.mime];
      if (!ext) throw new HostedModelError('unsupported', 'Meshy takes a PNG or JPEG picture.');
      report({ stage: 'uploading' });
      const created = MeshyCreate.safeParse(
        await api('meshy', '/openapi/v1/image-to-3d', { method: 'POST', json: { image_url: `data:${req.image.mime};base64,${req.image.data.toString('base64')}`, should_texture: true, enable_pbr: true } }, signal),
      );
      if (!created.success) throw new HostedModelError('bad-response', 'Meshy sent something unreadable.');
      const id = encodeURIComponent(created.data.result);
      report({ stage: 'queued' });
      const url = await poll(async () => meshyState(await api('meshy', `/openapi/v1/image-to-3d/${id}`, {}, signal)), deadline, signal, (fraction) =>
        report({ stage: 'generating', ...(fraction !== undefined ? { fraction } : {}) }),
      );
      report({ stage: 'downloading' });
      return { glb: await download('meshy', url, signal), taskId: created.data.result };
    }
    // Text: a geometry preview, then a refine that textures it — Meshy's two-step text-to-3D.
    const preview = MeshyCreate.safeParse(await api('meshy', '/openapi/v2/text-to-3d', { method: 'POST', json: { mode: 'preview', prompt: req.prompt } }, signal));
    if (!preview.success) throw new HostedModelError('bad-response', 'Meshy sent something unreadable.');
    report({ stage: 'queued' });
    await poll(async () => meshyState(await api('meshy', `/openapi/v2/text-to-3d/${encodeURIComponent(preview.data.result)}`, {}, signal)), deadline, signal, (fraction) =>
      report({ stage: 'generating', ...(fraction !== undefined ? { fraction } : {}) }),
    );
    const refine = MeshyCreate.safeParse(
      await api('meshy', '/openapi/v2/text-to-3d', { method: 'POST', json: { mode: 'refine', preview_task_id: preview.data.result, enable_pbr: true } }, signal),
    );
    if (!refine.success) throw new HostedModelError('bad-response', 'Meshy sent something unreadable.');
    const url = await poll(async () => meshyState(await api('meshy', `/openapi/v2/text-to-3d/${encodeURIComponent(refine.data.result)}`, {}, signal)), deadline, signal, (fraction) =>
      report({ stage: 'refining', ...(fraction !== undefined ? { fraction } : {}) }),
    );
    report({ stage: 'downloading' });
    return { glb: await download('meshy', url, signal), taskId: refine.data.result };
  }

  async function runTripo(req: HostedRunRequest, signal: AbortSignal, deadline: number, report: (p: HostedProgress) => void): Promise<HostedRunResult> {
    let task: Record<string, unknown>;
    if (req.image) {
      const ext = IMAGE_TYPES.tripo[req.image.mime];
      if (!ext) throw new HostedModelError('unsupported', 'Tripo takes a PNG, JPEG or WebP picture.');
      report({ stage: 'uploading' });
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(req.image.data)], { type: req.image.mime }), `image.${ext}`);
      const upload = tripoData(await api('tripo', '/v2/openapi/upload', { method: 'POST', body: form }, signal), TripoUpload);
      task = { type: 'image_to_model', file: { type: ext, file_token: upload.image_token }, texture: true, pbr: true };
    } else {
      task = { type: 'text_to_model', prompt: req.prompt, texture: true, pbr: true };
    }
    const created = tripoData(await api('tripo', '/v2/openapi/task', { method: 'POST', json: task }, signal), TripoCreate);
    report({ stage: 'queued' });
    const url = await poll(async () => tripoState(await api('tripo', `/v2/openapi/task/${encodeURIComponent(created.task_id)}`, {}, signal)), deadline, signal, (fraction) =>
      report({ stage: 'generating', ...(fraction !== undefined ? { fraction } : {}) }),
    );
    report({ stage: 'downloading' });
    return { glb: await download('tripo', url, signal), taskId: created.task_id };
  }

  return {
    async hasKey(provider) {
      try {
        return Boolean((await deps.readKey(provider))?.trim());
      } catch {
        return false;
      }
    },
    async run(req, { signal, onProgress }) {
      if (!req.image && req.prompt.trim().length === 0) throw new HostedModelError('unsupported', 'Describe the model, or attach a picture of one object.');
      // Fail on a missing key before anything is uploaded.
      await key(req.provider);
      const deadline = now() + budgetMs;
      const report = (progress: HostedProgress) => onProgress?.(progress);
      return req.provider === 'meshy' ? runMeshy(req, signal, deadline, report) : runTripo(req, signal, deadline, report);
    },
  };
}
