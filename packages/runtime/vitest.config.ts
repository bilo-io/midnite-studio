import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
  resolve: {
    alias: {
      // Before the barrel: an object alias matches by prefix, in order.
      '@midnite/studio-shared/remote-config': fileURLToPath(new URL('../shared/src/remote-config.ts', import.meta.url)),
      '@midnite/studio-shared/tenants': fileURLToPath(new URL('../shared/src/tenants.ts', import.meta.url)),
      '@midnite/studio-shared/account': fileURLToPath(new URL('../shared/src/account.ts', import.meta.url)),
      '@midnite/studio-shared': fileURLToPath(new URL('../shared/src/index.ts', import.meta.url)),
    },
  },
});
