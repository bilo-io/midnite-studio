import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// `root` is src/, so PostCSS would look for its config there; point it at the app root.
export default defineConfig({
  plugins: [react()],
  root: at('./src'),
  base: './',
  css: { postcss: at('./') },
  resolve: {
    alias: {
      '@midnite/studio-feature-forge/renderer': at('../../packages/features/forge/renderer/index.ts'),
      '@midnite/studio-feature-tasks/renderer/state': at('../../packages/features/tasks/renderer/state.ts'),
      '@midnite/studio-feature-tasks/renderer': at('../../packages/features/tasks/renderer/index.ts'),
      '@midnite/studio-feature-forge-host/renderer': at('../../packages/features/forge-host/renderer/index.ts'),
      '@midnite/studio-feature-monitor/renderer': at('../../packages/features/monitor/renderer/index.ts'),
      '@midnite/studio-shared': at('../../packages/shared/src/index.ts'),
      '@midnite/studio-feature-report/renderer': at('../../packages/features/report/renderer/index.ts'),
      '@midnite/studio-frame/knowledge': at('../../packages/frame/src/knowledge/index.ts'),
      '@midnite/studio-frame/graph': at('../../packages/frame/src/graph/index.ts'),
      '@midnite/studio-frame/diff': at('../../packages/frame/src/diff/index.ts'),
      '@midnite/studio-frame/viewport3d': at('../../packages/frame/src/viewport3d/index.ts'),
      '@midnite/studio-frame/globe': at('../../packages/frame/src/globe/index.ts'),
      '@midnite/studio-frame': at('../../packages/frame/src/index.ts'),
    },
  },
  server: { port: 5200, strictPort: true },
  // A packaged renderer loads from file://, so a worker is imported with `?worker&inline` (see packages/app/vite.config.ts).
  worker: { format: 'es' },
  build: {
    outDir: at('./dist'),
    emptyOutDir: true,
  },
});
