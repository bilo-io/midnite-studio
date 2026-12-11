import { useEffect } from 'react';
import { LuGlobe } from 'react-icons/lu';

import { useUiStore } from '../../store/ui-store';

/**
 * Browser view entry for Studio's Browser sidenav category: opens the integrated BrowserPane
 * on mount and provides a one-click button to re-open or focus it.
 */
export function BrowserView() {
  useEffect(() => {
    useUiStore.getState().setBrowserOpen(true);
  }, []);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <LuGlobe className="h-8 w-8 text-muted-foreground" aria-hidden />
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-foreground">Midnite Browser</h2>
        <p className="text-xs text-muted-foreground">Browse docs, localhost previews and PRs alongside your workspace.</p>
      </div>
      <button
        type="button"
        onClick={() => useUiStore.getState().setBrowserOpen(true)}
        className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
      >
        Open Browser
      </button>
    </div>
  );
}

export default BrowserView;
