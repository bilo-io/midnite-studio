import { estimateAll, type TokenCounts } from './engine';
import type { TokenizerRequest, TokenizerResponse } from './worker-protocol';

/** The slice of a Worker the client uses, so a test can fake it and the real one needs no DOM lib here. */
export interface TokenizerWorkerLike {
  postMessage(message: TokenizerRequest): void;
  terminate(): void;
  onmessage: ((event: { data: TokenizerResponse }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onmessageerror?: ((event: unknown) => void) | null;
}

/** Below this many characters counting on the calling thread is cheaper than a message round trip. */
export const WORKER_THRESHOLD_CHARS = 8_000;

export interface TokenizerClient {
  /**
   * Every tokenizer's estimate for `text`. Large texts are counted in the worker. Requests are not cancelled or
   * coalesced and may resolve out of order: a live preview should keep a sequence number and drop stale results.
   */
  count(text: string): Promise<TokenCounts>;
  /** Stop the worker; pending counts settle on the calling thread. */
  dispose(): void;
}

export interface TokenizerClientOptions {
  /** Makes the worker; omitted (or throwing, as in a test or a locked-down origin) means count inline. */
  createWorker?: () => TokenizerWorkerLike;
  thresholdChars?: number;
}

export function createTokenizerClient(options: TokenizerClientOptions = {}): TokenizerClient {
  const threshold = options.thresholdChars ?? WORKER_THRESHOLD_CHARS;
  const pending = new Map<number, { text: string; resolve: (counts: TokenCounts) => void }>();
  let worker: TokenizerWorkerLike | null = null;
  let failed = options.createWorker === undefined;
  let nextId = 1;

  let workedOnce = false;
  let retried = false;

  // One at a time, a tick apart, so several large prompts do not block the thread in a single burst.
  const settleInline = (): void => {
    const entries = [...pending.values()];
    pending.clear();
    entries.forEach((entry, i) => setTimeout(() => entry.resolve(estimateAll(entry.text)), i));
  };

  const fail = (): void => {
    // A worker that had answered before gets one fresh start after an error; otherwise (or after that) count inline.
    if (!(workedOnce && !retried)) failed = true;
    else retried = true;
    worker?.terminate();
    worker = null;
    settleInline();
  };

  const ensureWorker = (): TokenizerWorkerLike | null => {
    if (worker || failed) return worker;
    try {
      const w = options.createWorker!();
      w.onmessage = (event) => {
        const entry = pending.get(event.data.id);
        if (!entry) return;
        pending.delete(event.data.id);
        workedOnce = true;
        entry.resolve(event.data.counts);
      };
      w.onerror = fail;
      w.onmessageerror = fail;
      worker = w;
    } catch {
      failed = true;
    }
    return worker;
  };

  return {
    count(text) {
      if (text.length < threshold) return Promise.resolve(estimateAll(text));
      const w = ensureWorker();
      if (!w) return Promise.resolve(estimateAll(text));
      return new Promise<TokenCounts>((resolve) => {
        const id = nextId++;
        pending.set(id, { text, resolve });
        w.postMessage({ id, text });
      });
    },
    dispose() {
      failed = true;
      worker?.terminate();
      worker = null;
      settleInline();
    },
  };
}
