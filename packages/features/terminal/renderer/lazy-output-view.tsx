import { Suspense, lazy } from 'react';

import { DelayedFallback } from '@midnite/studio-frame';

import type { OutputViewProps } from './output-view';

export type { OutputViewProps };

/** `OutputView` out of the entry chunk: it imports xterm, for the reason `lazy-terminal-view.tsx` gives. */
const OutputViewLazy = lazy(() => import('./output-view').then((m) => ({ default: m.OutputView })));

export function LazyOutputView(props: OutputViewProps) {
  return (
    <Suspense
      fallback={
        <div className={props.layoutClassName ?? 'h-full w-full'}>
          <DelayedFallback />
        </div>
      }
    >
      <OutputViewLazy {...props} />
    </Suspense>
  );
}
