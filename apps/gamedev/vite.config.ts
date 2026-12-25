import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const renderer = (name: string) => at(`../../packages/features/${name}/renderer/index.ts`);

// `root` is src/, so PostCSS would look for its config there; point it at the app root.
export default defineConfig({
  plugins: [react()],
  root: at('./src'),
  base: './',
  css: { postcss: at('./') },
  resolve: {
    // One React and React Query across the features, whose copies are peers.
    dedupe: ['react', 'react-dom', '@tanstack/react-query'],
    alias: {
      '@midnite/studio-feature-media-docs/renderer': at('../../packages/features/media-docs/renderer/index.ts'),
      '@midnite/studio-feature-media-images/renderer': at('../../packages/features/media-images/renderer/index.ts'),
      '@midnite/studio-feature-slides/renderer/modal': at('../../packages/features/slides/renderer/modal.ts'),
      '@midnite/studio-feature-slides/renderer': at('../../packages/features/slides/renderer/index.ts'),
      '@midnite/studio-feature-media-video/renderer': at('../../packages/features/media-video/renderer/index.ts'),
      '@midnite/studio-feature-media-audio/renderer': at('../../packages/features/media-audio/renderer/index.ts'),
      '@midnite/studio-module-creator/renderer': at('../../packages/modules/creator/renderer/index.ts'),
      '@midnite/studio-module-gamedev/renderer': at('../../packages/modules/gamedev/renderer/index.ts'),
      '@midnite/studio-feature-monitor/renderer': at('../../packages/features/monitor/renderer/index.ts'),
      '@midnite/studio-shared': at('../../packages/shared/src/index.ts'),
      '@midnite/studio-feature-report/renderer': at('../../packages/features/report/renderer/index.ts'),
      '@midnite/studio-frame/knowledge': at('../../packages/frame/src/knowledge/index.ts'),
      '@midnite/studio-frame/graph': at('../../packages/frame/src/graph/index.ts'),
      '@midnite/studio-frame/diff': at('../../packages/frame/src/diff/index.ts'),
      '@midnite/studio-frame/viewport3d': at('../../packages/frame/src/viewport3d/index.ts'),
      '@midnite/studio-frame/globe': at('../../packages/frame/src/globe/index.ts'),
      '@midnite/studio-frame': at('../../packages/frame/src/index.ts'),
      '@midnite/studio-feature-media-core/renderer': renderer('media-core'),
      '@midnite/studio-feature-media-map/renderer': renderer('media-map'),
      '@midnite/studio-feature-media-terrain/renderer': renderer('media-terrain'),
      '@midnite/studio-feature-media-sprite/renderer': renderer('media-sprite'),
      '@midnite/studio-feature-media-sprite/events': at('../../packages/features/media-sprite/renderer/events.ts'),
      '@midnite/studio-feature-media-model/renderer': renderer('media-model'),
      '@midnite/studio-feature-media-model/events': at('../../packages/features/media-model/renderer/events.ts'),
      '@midnite/studio-feature-media-model/kernel': at('../../packages/features/media-model/renderer/kernel.ts'),
      '@midnite/studio-feature-media-model/render-job': at('../../packages/features/media-model/renderer/render-job.ts'),
      '@midnite/studio-feature-media-game/renderer': renderer('media-game'),
    },
  },
  server: { port: 5183, strictPort: true },
  build: {
    outDir: at('./dist'),
    emptyOutDir: true,
  },
});
