import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // The contract and the runtime from source, so the suite needs no build ahead of it.
      '@midnite/studio-shared': fileURLToPath(new URL('../../shared/src/index.ts', import.meta.url)),
      '@midnite/studio-runtime': fileURLToPath(new URL('../../runtime/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['main/**/*.test.ts', 'renderer/**/*.test.{ts,tsx}', 'manifest.test.ts'],
    // The main half and the pure renderer modules run under node; the Prompt Lab's component tests opt into
    // jsdom with a `@vitest-environment jsdom` docblock.
    environment: 'node',
  },
});
