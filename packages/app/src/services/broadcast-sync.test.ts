import { createElement } from 'react';

import { cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import type { MidniteStudioBridge } from '@midnite/studio-shared';

import { useFilesStore } from '../features/files/files-store';
import { usePaletteStore } from '../features/themes/palette-store';
import { useActionsStore } from '../store/actions-store';
import { useAppearanceStore } from '../store/appearance-store';
import { useBrowserStore } from '@midnite/studio-feature-browser/renderer/store';
import { useSessionsStore } from '../store/sessions-store';
import { useUiStore } from '../store/ui-store';
import { useWorkbenchStore } from '@midnite/studio-feature-database/renderer';
import { COMPANION_SYNC_KEYS, useBroadcastSync } from './broadcast-sync';

type RelayMessage = { id: string; origin: string; kind: string; payload: Record<string, unknown> };
type RelayHandler = (message: RelayMessage) => void;

/**
 * `window.midniteStudio.window.relay`/`onRelayed` faked the same way
 * `use-metrics-stream.test.tsx` fakes `metrics.onSample` — a handler list
 * this test can push messages into directly, standing in for main's real
 * `relayToOtherWindows`.
 */
function installBridge(): { relay: Mock; emit: RelayHandler } {
  let handler: RelayHandler | null = null;
  const relay = vi.fn();
  (window as unknown as { midniteStudio: Partial<MidniteStudioBridge> }).midniteStudio = {
    window: {
      relay,
      onRelayed: (h: RelayHandler) => {
        handler = h;
        return () => {
          handler = null;
        };
      },
    } as unknown as MidniteStudioBridge['window'],
  } as Partial<MidniteStudioBridge>;
  return {
    relay,
    emit: (message) => handler?.(message),
  };
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useBroadcastSync(), {
    wrapper: ({ children }) => createElement(QueryClientProvider, { client }, children),
  });
}

const UI_DEFAULTS = {
  selectedRepoId: null,
  selectedWorktreePath: null,
  terminalDetached: false,
  reposDetached: false,
  fabDetached: false,
  browserDetached: false,
};

describe('useBroadcastSync (Theme E)', () => {
  beforeEach(() => {
    useUiStore.setState(UI_DEFAULTS);
    document.documentElement.classList.remove('dark');
    usePaletteStore.setState({
      activePaletteId: 'github-dark',
      terminalPaletteOverride: null,
      editorPaletteOverride: null,
      userPalettes: [],
    });
  });

  afterEach(() => {
    // Every test mounts `useBroadcastSync` fresh — without unmounting the
    // previous one, its store subscriptions stay live and fire (against
    // whatever `window.midniteStudio` the NEXT test installs) on every
    // subsequent `setState`, inflating later tests' relay-call counts.
    cleanup();
    delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
    vi.restoreAllMocks();
  });

  it('applies an incoming ui message from another window', () => {
    const { emit } = installBridge();
    mount();

    emit({
      id: 'msg-1',
      origin: 'other-window',
      kind: 'ui',
      payload: { selectedRepoId: 'repo-9', selectedWorktreePath: null },
    });

    expect(useUiStore.getState().selectedRepoId).toBe('repo-9');
  });

  it('relays a workspace pinned in this window, so the other window does not write it away', () => {
    const { relay } = installBridge();
    mount();
    useUiStore.getState().toggleTerminalWorkspacePin('ws-relayed');
    expect(relay).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'ui',
        payload: expect.objectContaining({ terminalPinnedWorkspaces: ['ws-relayed'] }),
      }),
    );
    useUiStore.setState({ terminalPinnedWorkspaces: [] });
  });

  it('a duplicate message id applies once', () => {
    const { emit } = installBridge();
    mount();
    const setStateSpy = vi.spyOn(useUiStore, 'setState');

    const message: RelayMessage = {
      id: 'dup-1',
      origin: 'other-window',
      kind: 'ui',
      payload: { selectedRepoId: 'repo-dup' },
    };
    emit(message);
    emit({ ...message });

    expect(setStateSpy).toHaveBeenCalledTimes(1);
  });

  it('a self-originated message is ignored', () => {
    const { relay, emit } = installBridge();
    mount();

    // A real local change, which the hook relays outward.
    useUiStore.setState({ selectedRepoId: 'repo-local' });
    expect(relay).toHaveBeenCalledTimes(1);
    const sent = relay.mock.calls[0]?.[0] as RelayMessage;

    const setStateSpy = vi.spyOn(useUiStore, 'setState');
    // Echoing that exact message back (its real `origin` is this window's
    // own) must not re-apply it.
    emit(sent);

    expect(setStateSpy).not.toHaveBeenCalled();
  });

  it('applying suppresses rebroadcast — no ping-pong', () => {
    const { relay, emit } = installBridge();
    mount();
    relay.mockClear();

    emit({
      id: 'incoming-1',
      origin: 'other-window',
      kind: 'ui',
      payload: { selectedRepoId: 'repo-incoming' },
    });

    expect(useUiStore.getState().selectedRepoId).toBe('repo-incoming');
    // The subscriber that would otherwise re-send this exact change stayed
    // quiet while `applying` was set.
    expect(relay).not.toHaveBeenCalled();
  });

  it('a local ui-store change outside the allowlist is not sent', () => {
    const { relay } = installBridge();
    mount();
    relay.mockClear();

    useUiStore.setState({ terminalOpen: !useUiStore.getState().terminalOpen });

    expect(relay).not.toHaveBeenCalled();
  });

  it('syncs the whole appearance-store slice', () => {
    const { emit } = installBridge();
    mount();

    emit({
      id: 'appearance-1',
      origin: 'other-window',
      kind: 'appearance',
      payload: { accent: 'violet', density: 'compact' },
    });

    expect(useAppearanceStore.getState().accent).toBe('violet');
    expect(useAppearanceStore.getState().density).toBe('compact');
  });

  it('syncs browser-store tabs/groups/activeTabId', () => {
    const { emit } = installBridge();
    mount();

    emit({
      id: 'browser-1',
      origin: 'other-window',
      kind: 'browser',
      payload: {
        tabs: [{ id: 't1', kind: 'newtab', url: '', title: '', loading: false, canGoBack: false, canGoForward: false }],
        groups: [],
        activeTabId: 't1',
      },
    });

    expect(useBrowserStore.getState().activeTabId).toBe('t1');
    expect(useBrowserStore.getState().tabs).toHaveLength(1);
  });

  it('applies an incoming theme message as the same two DOM mutations', () => {
    const { emit } = installBridge();
    mount();

    emit({ id: 'theme-1', origin: 'other-window', kind: 'theme', payload: { dark: true } });

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  it('a local dark-class flip is relayed as a theme message', () => {
    const { relay } = installBridge();
    mount();
    relay.mockClear();

    document.documentElement.classList.add('dark');
    // MutationObserver callbacks run in a microtask; flush it.
    return Promise.resolve().then(() => {
      expect(relay).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'theme',
          // Phase 64 Theme B: the active palette id travels on this same
          // message now — `payload` itself needs `objectContaining` too,
          // since it is nested inside the outer matcher.
          payload: expect.objectContaining({ dark: true }),
        }),
      );
    });
  });

  it('applies an incoming palette change alongside the dark-class flip', () => {
    const { emit } = installBridge();
    mount();

    emit({
      id: 'theme-2',
      origin: 'other-window',
      kind: 'theme',
      payload: { dark: true, paletteId: 'monokai' },
    });

    expect(usePaletteStore.getState().activePaletteId).toBe('monokai');
  });

  it('a local palette change is relayed as a theme message, reaching popouts', () => {
    const { relay } = installBridge();
    mount();
    relay.mockClear();

    usePaletteStore.getState().setActivePalette('jetbrains-darcula');

    expect(relay).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'theme',
        payload: expect.objectContaining({ paletteId: 'jetbrains-darcula' }),
      }),
    );
  });

  it('an incoming watch message invalidates through the query client', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
    const { emit } = installBridge();

    renderHook(() => useBroadcastSync(), {
      wrapper: ({ children }) => createElement(QueryClientProvider, { client }, children),
    });

    emit({ id: 'watch-1', origin: 'other-window', kind: 'watch', payload: { repoId: 'repo-1', kind: 'index' } });

    expect(invalidateSpy).toHaveBeenCalled();
  });

  // Phase 81 Theme B: `'companion'` is a real `WindowRelayMessage.kind`, but
  // `use-window-sync.ts`/`navigate.ts` own it, not this module — asserted
  // here as "does nothing", the same as any kind this file has no case for.
  it('ignores a companion relay message — that kind belongs to use-window-sync.ts', () => {
    const { emit } = installBridge();
    mount();

    expect(() =>
      emit({ id: 'c-1', origin: 'other-window', kind: 'companion', payload: { replyTo: 'r', result: { ok: true, say: 'x' } } }),
    ).not.toThrow();
  });
});

/**
 * Phase 109 Theme B — the companion settings the detached companion popout
 * speaks with. Before this, a voice changed in the main window was not the
 * voice the popout used for its next line until it reloaded.
 */
describe('useBroadcastSync — companion settings (Phase 109 Theme B)', () => {
  beforeEach(() => {
    useUiStore.setState({
      ...UI_DEFAULTS,
      companionVoices: { system: null, local: null },
      companionVolume: 0.7,
      companionProfiles: [],
      companionActiveProfile: null,
      companionSttProvider: null,
    });
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
  });

  it('carries every key the popout reads, the phase\'s new ones included', () => {
    expect([...COMPANION_SYNC_KEYS].sort()).toEqual(
      [
        'companionVoices',
        'companionVolume',
        'companionSpeakAloud',
        'companionNames',
        'companionHonorifics',
        'companionPersonality',
        'companionAboutUser',
        'companionProfiles',
        'companionActiveProfile',
        'companionSttProvider',
      ].sort(),
    );
  });

  it('relays a local voice change to the other windows', () => {
    const { relay } = installBridge();
    mount();
    relay.mockClear();

    useUiStore.setState({ companionVoices: { system: null, local: 'af_bella' } });

    expect(relay).toHaveBeenCalledTimes(1);
    const message = relay.mock.calls[0]?.[0] as RelayMessage;
    expect(message.kind).toBe('ui');
    expect(message.payload).toMatchObject({ companionVoices: { system: null, local: 'af_bella' } });
  });

  it('applies an incoming voice and active profile from another window', () => {
    const { emit } = installBridge();
    mount();

    emit({
      id: 'companion-1',
      origin: 'other-window',
      kind: 'ui',
      payload: { companionVoices: { system: null, local: 'bm_george' }, companionActiveProfile: 'p1' },
    });

    expect(useUiStore.getState().companionVoices.local).toBe('bm_george');
    expect(useUiStore.getState().companionActiveProfile).toBe('p1');
  });

  it('still keeps companion state outside the list — the mic mode — local', () => {
    const { relay } = installBridge();
    mount();
    relay.mockClear();

    useUiStore.setState({ companionMicMode: useUiStore.getState().companionMicMode === 'push' ? 'toggle' : 'push' });

    expect(relay).not.toHaveBeenCalled();
  });
});

/**
 * Theme H — the page-selection slices. A page popout duplicates rather than
 * moves, so the same view runs in two windows at once and its selection is
 * what visibly drifts between them.
 */
describe('useBroadcastSync — page selection (Theme H)', () => {
  beforeEach(() => {
    useActionsStore.setState({ selectedRun: {}, selectedRunHost: {}, selectedJob: {} });
    useFilesStore.setState({ scopeKey: null, selectedPath: null });
    useWorkbenchStore.setState({ tabs: [], activeQueryTabId: null });
    useSessionsStore.setState({ selectedClosedSessionId: null });
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
    vi.restoreAllMocks();
  });

  it('relays the selected run, and the job it clears with it', () => {
    const { relay } = installBridge();
    mount();

    useActionsStore.getState().selectRun('repo-1', '42');

    const sent = relay.mock.calls.map(([m]) => m as RelayMessage).filter((m) => m.kind === 'actions');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.payload).toEqual({ selectedRun: { 'repo-1': '42' }, selectedRunHost: {}, selectedJob: {} });
  });

  it('applies an incoming run selection', () => {
    const { emit } = installBridge();
    mount();

    emit({
      id: 'run-1',
      origin: 'other-window',
      kind: 'actions',
      payload: { selectedRun: { 'repo-1': '99' }, selectedJob: {} },
    });

    expect(useActionsStore.getState().selectedRun).toEqual({ 'repo-1': '99' });
  });

  it('carries the files scope alongside the path, so a relPath is never applied under a stale checkout', () => {
    const { relay } = installBridge();
    mount();

    useFilesStore.getState().ensureScope('repo:main');
    useFilesStore.getState().selectFile('packages/app/src/app.tsx');

    const sent = relay.mock.calls.map(([m]) => m as RelayMessage).filter((m) => m.kind === 'files');
    expect(sent.at(-1)?.payload).toEqual({
      scopeKey: 'repo:main',
      selectedPath: 'packages/app/src/app.tsx',
    });
  });

  it('relays the Database view\'s query tabs and the active one', () => {
    const { relay } = installBridge();
    mount();

    useWorkbenchStore.getState().openTab({ kind: 'query', connectionId: 'c1', label: 'Query 1', sql: '' });

    const sent = relay.mock.calls.map(([m]) => m as RelayMessage).filter((m) => m.kind === 'workbench');
    const payload = sent.at(-1)?.payload as { tabs: unknown[]; activeQueryTabId: string | null };
    expect(payload.tabs).toHaveLength(1);
    expect(payload.activeQueryTabId).toBe('query:c1:Query 1');
  });

  /*
    Phase 67 Theme F: the fourth page-selection slice. The history *list*
    stays local (Decision 6) — only which closed session is selected travels.
  */
  it('relays the selected closed session', () => {
    const { relay } = installBridge();
    mount();

    useSessionsStore.getState().selectClosedSession('term-1');

    const sent = relay.mock.calls.map(([m]) => m as RelayMessage).filter((m) => m.kind === 'sessions');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.payload).toEqual({ selectedClosedSessionId: 'term-1' });
  });

  it('applies an incoming closed-session selection', () => {
    const { emit } = installBridge();
    mount();

    emit({
      id: 'sess-1',
      origin: 'other-window',
      kind: 'sessions',
      payload: { selectedClosedSessionId: 'term-2' },
    });

    expect(useSessionsStore.getState().selectedClosedSessionId).toBe('term-2');
  });

  /*
    The line Theme H deliberately does not cross. Expanding a directory is how
    ONE window is arranged to look at a checkout, not a shared answer to "what
    am I looking at" — relaying it would snap the other window's tree open
    under the user's cursor.
  */
  it('does not relay view furniture — expanded dirs and collapsed workflow groups stay local', () => {
    const { relay } = installBridge();
    mount();

    useFilesStore.getState().ensureScope('repo:main');
    relay.mockClear();

    useFilesStore.getState().toggleDir('packages');
    useActionsStore.getState().toggleWorkflow('repo-1', 'CI');

    expect(relay).not.toHaveBeenCalled();
  });

  it('a relayed page selection does not ping-pong back out', () => {
    const { relay, emit } = installBridge();
    mount();

    emit({
      id: 'wb-1',
      origin: 'other-window',
      kind: 'workbench',
      payload: { tabs: [], activeQueryTabId: null },
    });
    emit({
      id: 'act-1',
      origin: 'other-window',
      kind: 'actions',
      payload: { selectedRun: { 'repo-1': '5' }, selectedJob: {} },
    });
    emit({
      id: 'sess-2',
      origin: 'other-window',
      kind: 'sessions',
      payload: { selectedClosedSessionId: 'term-3' },
    });

    expect(relay).not.toHaveBeenCalled();
  });
});

/**
 * The flicker regression.
 *
 * A relayed theme message used to make the receiving window immediately
 * rebroadcast it, because `applying` is reset synchronously in `applyIncoming`'s
 * `finally` while a `MutationObserver` callback is delivered a microtask later.
 * Two windows echoed once and damped; three — a main window and two detached
 * pages — amplified into a class flipping on `<html>` many times a second.
 */
describe('useBroadcastSync — theme echo', () => {
  beforeEach(() => {
    document.documentElement.classList.remove('dark');
    try {
      localStorage.removeItem('midnite.theme');
    } catch {
      /* jsdom always has storage; the guard mirrors the source. */
    }
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
    vi.restoreAllMocks();
  });

  it('does not rebroadcast a theme it was just told to apply', async () => {
    const { relay, emit } = installBridge();
    mount();

    // Ids must be unique across the WHOLE file: `seenIds` is module-level and
    // deliberately survives between tests, so reusing an earlier test's id is
    // silently deduplicated and the message never applies.
    emit({ id: 'echo-apply', origin: 'other-window', kind: 'theme', payload: { dark: true } });
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    // The observer fires as a microtask, strictly after `applying` is back to
    // false — so waiting is the whole point of this assertion.
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(relay.mock.calls.filter(([m]) => (m as RelayMessage).kind === 'theme')).toHaveLength(0);
  });

  it('still broadcasts a theme flip this window made itself', async () => {
    const { relay } = installBridge();
    mount();

    document.documentElement.classList.add('dark');
    await new Promise((resolve) => setTimeout(resolve, 0));

    const sent = relay.mock.calls.map(([m]) => m as RelayMessage).filter((m) => m.kind === 'theme');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.payload).toMatchObject({ dark: true });
  });

  /*
    `ThemeProvider` reads `localStorage['midnite.theme']` once on mount and then
    drives the class off React state. Applying a relayed theme without writing
    that key left the DOM and that state disagreeing, so the next reload snapped
    back — and broadcast the snap.
  */
  it('writes the applied theme through to ThemeProvider own storage key', () => {
    const { emit } = installBridge();
    mount();

    emit({ id: 'echo-storage', origin: 'other-window', kind: 'theme', payload: { dark: true } });

    expect(localStorage.getItem('midnite.theme')).toBe('dark');
  });
});
