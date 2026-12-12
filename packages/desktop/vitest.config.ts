import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      // The Startup module's main barrel re-exports its bridge, whose two source-path imports the shared and
      // runtime packages do not export; the bundle resolves them through tsconfig paths, the tests through these
      // (from source, so vite transforms them instead of Node requiring the built CommonJS).
      '@midnite/studio-module-startup/main': at('../modules/startup/main/index.ts'),
      '@midnite/studio-shared/ipc/channels': at('../shared/src/ipc/channels.ts'),
      '@midnite/studio-runtime/app-main/bridge-slice': at('../runtime/src/app-main/bridge-slice.ts'),
      // Midnyte Account (Phase 156): main imports these by subpath, as the bundle aliases them.
      '@midnite/studio-shared/account': at('../shared/src/account.ts'),
      '@midnite/studio-shared/server-origin': at('../shared/src/server-origin.ts'),
      '@midnite/studio-runtime/account/account-service': at('../runtime/src/account/account-service.ts'),
    },
  },
  test: {
    // Only electron-free modules are unit-tested here — anything importing
    // `electron` can't run outside the Electron runtime. `scripts/**` picks up
    // the packaging scripts' own electron-free helpers (e.g. verify-dist.mjs's
    // yaml-scalar.mjs, Phase 53 Theme C) — the scripts themselves stay
    // untested here on purpose; they're integration-proven against a real
    // `moon run desktop:dist` build, not unit-proven against a fake one.
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
    environment: 'node',
    // No test can act as the user on GitHub (a stale mock once let the real `gh` open an issue).
    setupFiles: ['../../scripts/vitest-isolate-gh.mjs'],
  },
});
