// @vitest-environment node
import { createRecordingContext } from '@midnite/studio-runtime';
import { describe, expect, it } from 'vitest';

import { browserMainDeps, type BrowserLog, type BrowserMainDeps } from './browser-main-deps';
import { browserMain, type BrowserMainServices } from './index';

const log = Object.assign(() => {}, { warn: () => {}, error: () => {} }) as unknown as BrowserLog;

describe('browserMain.register', () => {
  it('forwards every main dep, so the download scan and visit hooks reach the services', () => {
    const onDownloadDone: NonNullable<BrowserMainDeps['onDownloadDone']> = () => {};
    const onPageVisited: NonNullable<BrowserMainDeps['onPageVisited']> = () => {};
    const onPageDeepLink: NonNullable<BrowserMainDeps['onPageDeepLink']> = () => {};
    browserMain.register(createRecordingContext(), {
      electron: {} as BrowserMainDeps['electron'],
      log,
      readDiscardSettings: () => ({}),
      onDownloadDone,
      onPageVisited,
      onPageDeepLink,
      // Every sender method is a no-op: only the installed deps are under test.
      sender: new Proxy({}, { get: () => () => {} }) as BrowserMainServices['sender'],
      getMainWindow: () => null,
    });
    const deps = browserMainDeps();
    expect(deps.onDownloadDone).toBe(onDownloadDone);
    expect(deps.onPageVisited).toBe(onPageVisited);
    expect(deps.onPageDeepLink).toBe(onPageDeepLink);
    // Unset, devtools stay closed.
    expect(deps.devToolsAllowed).toBe(false);
  });
});
