import { describe, expect, it } from 'vitest';

import { createTokenizerClient, type TokenizerWorkerLike } from './client';
import { estimateAll } from './engine';
import type { TokenizerRequest } from './worker-protocol';

class FakeWorker implements TokenizerWorkerLike {
  onmessage: TokenizerWorkerLike['onmessage'] = null;
  onerror: TokenizerWorkerLike['onerror'] = null;
  posted: TokenizerRequest[] = [];
  terminated = false;
  postMessage(m: TokenizerRequest): void {
    this.posted.push(m);
    queueMicrotask(() => this.onmessage?.({ data: { id: m.id, counts: estimateAll(m.text) } }));
  }
  terminate(): void {
    this.terminated = true;
  }
}

describe('createTokenizerClient', () => {
  it('counts small text inline without making a worker', async () => {
    let made = 0;
    const client = createTokenizerClient({ createWorker: () => (made++, new FakeWorker()) });
    expect(await client.count('hello world')).toEqual(estimateAll('hello world'));
    expect(made).toBe(0);
  });

  it('sends large text to one shared worker and resolves with its answer', async () => {
    const worker = new FakeWorker();
    let made = 0;
    const client = createTokenizerClient({ createWorker: () => (made++, worker), thresholdChars: 10 });
    const [a, b] = await Promise.all([client.count('a'.repeat(50)), client.count('b c d e f g h i j k l')]);
    expect(a).toEqual(estimateAll('a'.repeat(50)));
    expect(b).toEqual(estimateAll('b c d e f g h i j k l'));
    expect(made).toBe(1);
    expect(worker.posted).toHaveLength(2);
  });

  it('falls back inline when there is no worker or it cannot be made', async () => {
    const text = 'x '.repeat(100);
    expect(await createTokenizerClient({ thresholdChars: 1 }).count(text)).toEqual(estimateAll(text));
    const throwing = createTokenizerClient({ createWorker: () => { throw new Error('blocked'); }, thresholdChars: 1 });
    expect(await throwing.count(text)).toEqual(estimateAll(text));
  });

  it('settles pending counts inline when the worker errors or is disposed', async () => {
    const worker = new FakeWorker();
    worker.postMessage = () => {};
    const client = createTokenizerClient({ createWorker: () => worker, thresholdChars: 1 });
    const pending = client.count('hello there');
    worker.onerror?.(new Error('boom'));
    expect(await pending).toEqual(estimateAll('hello there'));
    expect(worker.terminated).toBe(true);
    const again = createTokenizerClient({ createWorker: () => { const w = new FakeWorker(); w.postMessage = () => {}; return w; }, thresholdChars: 1 });
    const p2 = again.count('abc def');
    again.dispose();
    expect(await p2).toEqual(estimateAll('abc def'));
  });

  it('counts inline after dispose and ignores a reply with an unknown id', async () => {
    const worker = new FakeWorker();
    const client = createTokenizerClient({ createWorker: () => worker, thresholdChars: 1 });
    expect(await client.count('some text here')).toEqual(estimateAll('some text here'));
    worker.onmessage?.({ data: { id: 999, counts: estimateAll('x') } });
    client.dispose();
    expect(await client.count('after dispose')).toEqual(estimateAll('after dispose'));
    expect(worker.posted).toHaveLength(1);
  });

  it('restarts the worker once after an error when it had worked, then stays inline', async () => {
    const workers: FakeWorker[] = [];
    const client = createTokenizerClient({ createWorker: () => { const w = new FakeWorker(); workers.push(w); return w; }, thresholdChars: 1 });
    await client.count('first text');
    workers[0]!.onerror?.(new Error('transient'));
    await client.count('second text');
    expect(workers).toHaveLength(2);
    workers[1]!.onerror?.(new Error('again'));
    await client.count('third text');
    expect(workers).toHaveLength(2);
  });
});
