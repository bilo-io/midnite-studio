// The renderer's worker, imported with `?worker&inline` like Monaco's (see `packages/app/vite.config.ts` for why
// `&inline`: a packaged window has an opaque `file://` origin that refuses a worker built from a file URL).
// Kept out of the `renderer` barrel on purpose: bare vitest cannot resolve the query, so only the app, which
// builds with Vite, imports this file (`@midnite/studio-feature-prompts/renderer/tokenizer-worker`).
import TokenizerWorker from './tokenizer.worker?worker&inline';

import { createTokenizerClient, type TokenizerClient, type TokenizerWorkerLike } from './client';

export function createBrowserTokenizerClient(): TokenizerClient {
  return createTokenizerClient({ createWorker: () => new TokenizerWorker() as unknown as TokenizerWorkerLike });
}
