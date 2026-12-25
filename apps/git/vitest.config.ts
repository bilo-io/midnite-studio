import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@midnite/studio-feature-report/bridge': at('../../packages/features/report/bridge.ts'),
      '@midnite/forge-github-core': at('../../packages/forge-github-core/src/index.ts'),
      '@midnite/studio-feature-forge/bridge': at('../../packages/features/forge/bridge.ts'),
      '@midnite/studio-feature-forge/main': at('../../packages/features/forge/main/index.ts'),
      '@midnite/studio-feature-forge/renderer': at('../../packages/features/forge/renderer/index.ts'),
      '@midnite/studio-feature-tasks/renderer/state': at('../../packages/features/tasks/renderer/state.ts'),
      '@midnite/studio-feature-tasks/renderer': at('../../packages/features/tasks/renderer/index.ts'),
      '@midnite/studio-feature-forge-host/bridge': at('../../packages/features/forge-host/bridge.ts'),
      '@midnite/studio-feature-forge-host/main': at('../../packages/features/forge-host/main/index.ts'),
      '@midnite/studio-feature-forge-host/renderer': at('../../packages/features/forge-host/renderer/index.ts'),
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
      '@midnite/studio-git-engine': at('../../packages/git-engine/src/index.ts'),
    },
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'main/**/*.test.ts'],
    environment: 'jsdom',
    setupFiles: [at('../../packages/frame/src/vitest-setup.ts')],
  },
});
