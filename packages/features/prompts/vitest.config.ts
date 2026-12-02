import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      // The contract and the runtime from source, so the suite needs no build ahead of it.
      '@midnite/studio-shared': fileURLToPath(new URL('../../shared/src/index.ts', import.meta.url)),
      '@midnite/studio-runtime': fileURLToPath(new URL('../../runtime/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['main/**/*.test.ts', 'renderer/**/*.test.ts', 'manifest.test.ts'],
    environment: 'node',
  },
});
