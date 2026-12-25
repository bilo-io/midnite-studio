import { Suspense, lazy } from 'react';

import { vanguardViews } from '@midnite/studio-feature-vanguard/renderer';

import { RunPanel } from './run-panel';

// The feature's one view, kept in its own lazy chunk as the feature intends.
const VanguardPage = lazy(() => vanguardViews.vanguard().then((component) => ({ default: component })));

/**
 * The view Vanguard shows inside the shell: the feature's page, which owns its tabs and scroll, over the live output of its
 * actions. Its Overview is this app's Dashboard.
 */
export function VanguardHome() {
  return (
    <main className="flex h-full min-h-0 w-full flex-col overflow-hidden" aria-label="Guardian">
      <div className="min-h-0 flex-1">
        <Suspense fallback={<p className="p-4 text-xs text-muted-foreground">Loading Guardian…</p>}>
          <VanguardPage overviewLabel="Dashboard" />
        </Suspense>
      </div>
      <RunPanel />
    </main>
  );
}
