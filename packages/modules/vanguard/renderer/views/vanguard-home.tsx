import { Suspense, lazy } from 'react';

import { vanguardViews } from '@midnite/studio-feature-vanguard/renderer';

// The feature's one view, kept in its own lazy chunk as the feature intends.
const VanguardPage = lazy(() => vanguardViews.vanguard().then((component) => ({ default: component })));

/** The view Vanguard shows inside the shell: the feature's page, which owns its tabs and scroll. Its Overview is this app's Dashboard. */
export function VanguardHome() {
  return (
    <main className="flex h-full min-h-0 w-full flex-col overflow-hidden" aria-label="Guardian">
      <Suspense fallback={<p className="p-4 text-xs text-muted-foreground">Loading Guardian…</p>}>
        <VanguardPage overviewLabel="Dashboard" />
      </Suspense>
    </main>
  );
}
