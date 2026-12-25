import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@midnite/studio-module-money/bridge': at('../../packages/modules/money/main/bridge.ts'),
      '@midnite/studio-module-money/main': at('../../packages/modules/money/main/index.ts'),
      '@midnite/studio-module-money/renderer': at('../../packages/modules/money/renderer/index.ts'),
      '@midnite/studio-feature-monitor/renderer': at('../../packages/features/monitor/renderer/index.ts'),
      '@midnite/studio-feature-monitor/main': at('../../packages/features/monitor/main/index.ts'),
      '@midnite/studio-feature-monitor/bridge': at('../../packages/features/monitor/bridge.ts'),
      '@midnite/studio-shared/ipc/channels': at('../../packages/shared/src/ipc/channels.ts'),
      '@midnite/studio-runtime/app-main/bridge-slice': at('../../packages/runtime/src/app-main/bridge-slice.ts'),
      '@midnite/studio-runtime/app-main/suite-preload': at('../../packages/runtime/src/app-main/suite-preload.ts'),
      '@midnite/studio-shared': at('../../packages/shared/src/index.ts'),
      '@midnite/studio-feature-report/main': at('../../packages/features/report/main/index.ts'),
      '@midnite/studio-feature-report/renderer': at('../../packages/features/report/renderer/index.ts'),
      '@midnite/studio-frame/knowledge': at('../../packages/frame/src/knowledge/index.ts'),
      '@midnite/studio-frame/graph': at('../../packages/frame/src/graph/index.ts'),
      '@midnite/studio-frame/diff': at('../../packages/frame/src/diff/index.ts'),
      '@midnite/studio-frame/viewport3d': at('../../packages/frame/src/viewport3d/index.ts'),
      '@midnite/studio-frame/globe': at('../../packages/frame/src/globe/index.ts'),
      '@midnite/studio-frame': at('../../packages/frame/src/index.ts'),
      '@midnite/studio-runtime': at('../../packages/runtime/src/index.ts'),
      '@midnite/studio-feature-finance/main': at('../../packages/features/finance/main/index.ts'),
      '@midnite/studio-feature-ledger/main': at('../../packages/features/ledger/main/index.ts'),
      '@midnite/studio-module-accountant/bridge': at('../../packages/modules/accountant/main/bridge.ts'),
      '@midnite/studio-module-accountant/main': at('../../packages/modules/accountant/main/index.ts'),
      '@midnite/studio-feature-finance/renderer': at('../../packages/features/finance/renderer/index.ts'),
      '@midnite/studio-feature-ledger/renderer': at('../../packages/features/ledger/renderer/index.ts'),
      '@midnite/studio-module-accountant/renderer': at('../../packages/modules/accountant/renderer/index.ts'),
    },
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'main/**/*.test.ts'],
    environment: 'jsdom',
    setupFiles: [at('../../packages/frame/src/vitest-setup.ts')],
  },
});
