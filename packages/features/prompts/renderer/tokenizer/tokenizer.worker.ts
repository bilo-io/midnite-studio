/// Worker entry: counts every tokenizer for a text off the render thread. Bundled by Vite through
/// `worker-factory.ts` (`?worker&inline`, the repo's pattern; see `packages/app/vite.config.ts`).
import { estimateAll } from './engine';
import type { TokenizerRequest, TokenizerResponse } from './worker-protocol';

interface WorkerScope {
  onmessage: ((event: { data: TokenizerRequest }) => void) | null;
  postMessage(message: TokenizerResponse): void;
}

const scope = globalThis as unknown as WorkerScope;

scope.onmessage = (event) => {
  const { id, text } = event.data;
  scope.postMessage({ id, counts: estimateAll(text) });
};
