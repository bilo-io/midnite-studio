// e2e-select: which Playwright specs a change needs (Phase 159 Theme E).
//
//   skip      macOS lanes are off, or nothing the browser suite loads changed
//   targeted  one macOS job: the specs of the affected projects plus the `@smoke` tests
//   full      the whole suite over four shards: shared code, the shell, a spec helper, or too many specs
//
// SPEC_OWNERS names, for each spec, what it exercises: project ids, or `app:<folder>` for a folder of
// packages/app/src/{features,compose}. Every spec must be listed (e2e-select.test.mjs), `[]` meaning only the
// full suite and its own edits run it.

export const FULL_SHARDS = [1, 2, 3, 4];
/** Past this many specs one job is slower than the four shards. */
export const MAX_TARGETED_SPECS = 25;

const TERMINAL = ['feature-terminal', 'app:terminal'];
const GRAPH = ['app:graph', 'app:commit'];
const GAME = ['feature-media-game', 'app:media-game'];
const MODEL = ['feature-media-model', 'app:media-model'];

export const SPEC_OWNERS = {
  'animation-player.spec.ts': MODEL,
  'browser-interstitial.spec.ts': ['feature-browser', 'app:browser'],
  'browser-pane.spec.ts': ['feature-browser', 'app:browser'],
  'browser-permission-bar.spec.ts': ['feature-browser', 'app:browser'],
  'cascade-reduced-motion.spec.ts': ['feature-forge', 'app:forge'],
  'changes-panel.spec.ts': ['app:changes', 'app:status'],
  'chats-layout.spec.ts': ['feature-chats', 'app:chats'],
  'commit-inspector.spec.ts': ['app:commit', 'app:diff'],
  'companion-panel-glow.spec.ts': ['feature-companion', 'app:companion'],
  'companion-panel.spec.ts': ['feature-companion', 'app:companion'],
  'content-modal-bounds.spec.ts': [...GRAPH, ...TERMINAL],
  'councils.spec.ts': ['feature-councils', 'app:councils'],
  'csp.spec.ts': [],
  'cyber-globe.spec.ts': ['feature-vanguard', 'app:dashboard', 'app-vanguard'],
  'database-query-flow.spec.ts': ['feature-database', 'app:database'],
  'diff-blank-rows.spec.ts': ['app:diff'],
  'diff-header-alignment.spec.ts': ['app:diff'],
  'diff-scroll-perf.spec.ts': ['app:diff'],
  'diff-view.spec.ts': ['app:diff'],
  'error-boundary.spec.ts': [],
  'fab-loops.spec.ts': ['feature-loops', 'app:loops', 'app:quick-access', ...TERMINAL],
  'files-editor.spec.ts': ['app:files'],
  'files-view.spec.ts': ['app:files'],
  'finance-dashboard.spec.ts': ['feature-finance', 'app:finance'],
  'focus-return.spec.ts': ['feature-browser', 'app:browser', 'app:quick-access'],
  'footer-monitor.spec.ts': ['feature-monitor', 'app:monitor', 'app:status-bar'],
  'game-level-editor.spec.ts': GAME,
  'graph-ci-column.spec.ts': [...GRAPH, 'feature-forge', 'app:forge'],
  'graph-inline-panels.spec.ts': GRAPH,
  'graph-recency.spec.ts': GRAPH,
  'graph-selection.spec.ts': GRAPH,
  'graph-themes.spec.ts': [...GRAPH, 'app:themes'],
  'kanban.spec.ts': ['feature-tasks', 'app:tasks'],
  'knowledge-canvas.spec.ts': ['feature-notes', 'knowledge', 'app:notes'],
  'landing.spec.ts': ['app:landing'],
  'level-asset-drop.spec.ts': GAME,
  'level-multiselect.spec.ts': GAME,
  'link-routing.spec.ts': ['feature-forge', 'app:forge', 'app:repos'],
  'lock-screen-widgets.spec.ts': ['app:screensaver', 'feature-monitor', 'app:monitor', 'feature-finance', 'app:finance', 'app:weather'],
  'media-images.spec.ts': ['feature-media-images', 'app:media-images', 'app:media'],
  'midnite-menu.spec.ts': ['app:repos', 'feature-forge', 'app:forge'],
  'model-editor.spec.ts': MODEL,
  'model-explorer.spec.ts': MODEL,
  'nav-chord-tooltips.spec.ts': [],
  'nav-shell.spec.ts': [],
  'notes.spec.ts': ['feature-notes', 'app:notes'],
  'overlay-stacking.spec.ts': ['app:themes', 'app:titlebar-status'],
  'panel-glow.spec.ts': ['app:quick-access', 'app:titlebar-status'],
  'panel-snap.spec.ts': ['app:repos', 'feature-loops', 'app:loops'],
  'piano-roll.spec.ts': ['feature-media-audio', 'app:media-audio'],
  'privacy-network.spec.ts': ['app:geo', 'app:weather', 'app:dashboard'],
  'quick-access-menu.spec.ts': ['app:quick-access', 'feature-loops', 'app:loops'],
  'rail-version.spec.ts': ['app:version'],
  'ref-drag.spec.ts': GRAPH,
  'ref-sync.spec.ts': GRAPH,
  'repos-workbench.spec.ts': ['app:repos', 'app:changes'],
  'reveal-commit.spec.ts': GRAPH,
  'review-writes.spec.ts': ['feature-forge', 'app:forge'],
  'reviews.spec.ts': ['feature-forge', 'app:forge'],
  'screensaver-loop-glow.spec.ts': ['app:screensaver', 'feature-loops', 'app:loops'],
  'sessions-live-terminal.spec.ts': ['feature-sessions', 'app:sessions', ...TERMINAL],
  'settings-pages.spec.ts': ['app:settings'],
  'setup-fab-handoff.spec.ts': ['app:setup', 'app:quick-access'],
  'setup-overlay.spec.ts': ['app:setup'],
  'shortcut-rail.spec.ts': ['app:palette', 'app:status-bar'],
  'sprite-render.spec.ts': ['feature-media-sprite', 'app:media-sprite'],
  'status-bar.spec.ts': ['app:status-bar', 'app:repos'],
  'suite-shell/startup-projections.spec.ts': ['app-startup'],
  'suite-shell/startup-updates.spec.ts': ['app-startup'],
  'suite-shell/startup.spec.ts': ['app-startup'],
  'suite-shell/suite-shell.spec.ts': ['app-vanguard', 'app-agents'],
  'terminal-dock.spec.ts': TERMINAL,
  'terminal-lazy-preload.spec.ts': TERMINAL,
  'terminal-links.spec.ts': TERMINAL,
  'terminal-palette-switch.spec.ts': [...TERMINAL, 'app:themes'],
  'terminal-reveal.spec.ts': TERMINAL,
  'terminal.spec.ts': TERMINAL,
  'titlebar-agents.spec.ts': ['app:agent', 'app:titlebar-status', 'feature-agent-profiles', 'feature-sessions', ...TERMINAL],
  'unified-sessions-chats.spec.ts': ['feature-sessions', 'app:sessions', 'feature-chats', 'app:chats', ...TERMINAL],
  'web-apps-rail-reveal.spec.ts': ['feature-browser', 'app:browser'],
  'workflows.spec.ts': ['feature-workflows', 'app:workflows'],
};

const SPEC = /^packages\/app\/e2e\/(.+\.spec\.ts)$/;
/** Suites this lane does not run: they have their own configs. */
const OTHER_SUITES = /^packages\/app\/e2e\/(perf|visual)\//;
const APP_FOLDER = /^packages\/app\/src\/(?:features|compose)\/([\w-]+?)(?:\/|-host\.tsx?$)/;
const APP_UNIT_TEST = /^packages\/app\/src\/.*\.test\.tsx?$/;

/** One regex for `--grep`: the smoke tests, or any test of these files. Playwright matches it against "project file title tags". */
export function grepFor(specs) {
  if (specs.length === 0) return '@smoke';
  const files = specs.map((s) => s.replace(/\.spec\.ts$/, '')).join('|');
  return `@smoke|(^| )(${files})[.]spec[.]ts( |$)`;
}

/**
 * @param {{ runMacos: boolean, runFull?: boolean, files?: string[], affectedProjects?: string[] }} input
 * @returns {{ mode: 'skip' | 'targeted' | 'full', shards: number[], specs: string[], grep: string }}
 */
export function selectE2e({ runMacos, runFull = false, files = [], affectedProjects = [] }) {
  // A skipped job still needs a non-empty matrix to be a valid workflow.
  const skip = { mode: 'skip', shards: [1], specs: [], grep: '' };
  const full = { mode: 'full', shards: FULL_SHARDS, specs: [], grep: '' };
  if (!runMacos) return skip;
  if (runFull) return full;

  const owners = new Set(affectedProjects);
  const specs = new Set();
  for (const file of files) {
    if (!file.startsWith('packages/app/')) {
      // The frame is the shell every view renders in.
      if (file.startsWith('packages/frame/') || file.startsWith('apps/studio/')) return full;
      continue;
    }
    if (OTHER_SUITES.test(file) || APP_UNIT_TEST.test(file) || file.endsWith('.md')) continue;
    const spec = SPEC.exec(file)?.[1];
    if (spec) {
      if (spec in SPEC_OWNERS) specs.add(spec);
      continue;
    }
    const folder = APP_FOLDER.exec(file)?.[1];
    if (!folder) return full;
    owners.add(`app:${folder}`);
  }
  const loaded = ['app', 'app-vanguard', 'app-agents', 'app-startup'];
  if (!affectedProjects.some((id) => loaded.includes(id))) return skip;
  for (const [spec, by] of Object.entries(SPEC_OWNERS)) if (by.some((o) => owners.has(o))) specs.add(spec);
  if (specs.size > MAX_TARGETED_SPECS) return full;
  const chosen = [...specs].sort();
  return { mode: 'targeted', shards: [1], specs: chosen, grep: grepFor(chosen) };
}
