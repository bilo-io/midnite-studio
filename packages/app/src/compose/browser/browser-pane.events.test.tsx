import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MidniteStudioBridge } from '@midnite/studio-shared';

import { DialogHost } from '../../components/dialog-host';
import { useBrowserStore } from '@midnite/studio-feature-browser/renderer/store';
import { BrowserPane } from '@midnite/studio-feature-browser/renderer/testing';
import { useToastStore } from '../../store/toast-store';
import { useUiStore } from '../../store/ui-store';
import { StudioProviders } from '../studio-providers';

/**
 * Migrated from `e2e/browser-pane.spec.ts` (Phase 116 Theme C, wave C5b): the engine-event cases
 * (crash, `window.open`, blocked download), tab groups, the pane's exit class and the
 * `setVisible(false)` on close. All DOM, store state and recorded bridge calls, so they run under
 * jsdom with the same mocked `browser` bridge `browser-pane.test.tsx` uses. What stays in
 * Playwright needs real layout, focus order, chord routing or a real tween.
 */
class StubResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
vi.stubGlobal('ResizeObserver', StubResizeObserver);

let eventHandlers: ((event: unknown) => void)[] = [];
let setVisibleMock = vi.fn();
let reloadMock = vi.fn();

const push = (event: unknown) => {
  for (const handler of [...eventHandlers]) handler(event);
};

const pageTab = (id: string, url = 'https://example.com') => ({
  id,
  kind: 'page' as const,
  url,
  title: '',
  loading: false,
  canGoBack: false,
  canGoForward: false,
});

beforeEach(() => {
  eventHandlers = [];
  setVisibleMock = vi.fn();
  reloadMock = vi.fn();
  (window as unknown as { midniteStudio: Partial<MidniteStudioBridge> }).midniteStudio = {
    browser: {
      setVisible: setVisibleMock,
      setBounds: vi.fn(),
      create: vi.fn().mockResolvedValue(undefined),
      activate: vi.fn(),
      navigate: vi.fn(),
      close: vi.fn(),
      zoom: vi.fn(),
      reload: reloadMock,
      setKeepAwake: vi.fn(),
      setDiscardMs: vi.fn(),
      setSiteSafety: vi.fn(),
      setTrackerException: vi.fn(),
      onEvent: vi.fn((handler: (event: unknown) => void) => {
        eventHandlers.push(handler);
        return () => {
          eventHandlers = eventHandlers.filter((h) => h !== handler);
        };
      }),
    } as unknown as MidniteStudioBridge['browser'],
  };
  useBrowserStore.setState({ tabs: [], activeTabId: null, groups: [] });
  useUiStore.setState({ browserOpen: true, browserLayout: 'full', occluders: 0 });
  useToastStore.setState({ toasts: [] });
});

afterEach(cleanup);

function wrapper({ children }: { children: React.ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={queryClient}>
      <DialogHost>
        <StudioProviders>{children}</StudioProviders>
      </DialogHost>
    </QueryClientProvider>
  );
}

const renderPane = (shown = true) => render(<BrowserPane shown={shown} />, { wrapper });
const strip = () => screen.getByRole('tablist', { name: 'Browser tabs' });
const tabs = () => within(strip()).queryAllByRole('tab');
const address = () => screen.getByRole('textbox', { name: 'Address' }) as HTMLInputElement;

describe('opening the pane', () => {
  it('creates one blank tab, focused on the address bar', async () => {
    renderPane();

    await waitFor(() => expect(tabs()).toHaveLength(1));
    expect(screen.getByTestId('browser-newtab')).toBeDefined();
    await waitFor(() => expect(document.activeElement).toBe(address()));
  });
});

describe('engine events', () => {
  it('a crashed view is surfaced as tab state with a reload affordance, not a blank rectangle', async () => {
    useBrowserStore.setState({ tabs: [pageTab('tab-1')], activeTabId: 'tab-1' });
    renderPane();

    push({ kind: 'destroyed', tabId: 'tab-1', reason: 'crashed' });

    const crashed = await screen.findByTestId('browser-crashed');
    fireEvent.click(within(crashed).getByRole('button', { name: 'Reload page' }));
    await waitFor(() => expect(screen.queryByTestId('browser-crashed')).toBeNull());
    expect(reloadMock).toHaveBeenCalledWith({ tabId: 'tab-1' });
  });

  it('a window.open from a page becomes a new tab beside its opener', async () => {
    useBrowserStore.setState({ tabs: [pageTab('tab-1')], activeTabId: 'tab-1' });
    renderPane();
    expect(tabs()).toHaveLength(1);

    push({ kind: 'open-tab', tabId: 'tab-1', url: 'https://opened.example' });

    await waitFor(() => expect(tabs()).toHaveLength(2));
    expect(useBrowserStore.getState().tabs[1]?.url).toBe('https://opened.example');
    await waitFor(() => expect(address().value).toBe('opened.example'));
  });

  it('a blocked download is reported as a notification naming the file', async () => {
    useBrowserStore.setState({ tabs: [pageTab('tab-1')], activeTabId: 'tab-1' });
    renderPane();

    push({ kind: 'download-blocked', tabId: 'tab-1', filename: 'ubuntu.iso' });

    await waitFor(() =>
      expect(useToastStore.getState().toasts.map((t) => t.message).join(' ')).toMatch(
        /Download blocked: ubuntu\.iso/,
      ),
    );
  });
});

describe('tab groups', () => {
  it('a tab can be put in a new group, which then renames inline and collapses', async () => {
    useBrowserStore.setState({ tabs: [pageTab('tab-1')], activeTabId: 'tab-1' });
    renderPane();

    fireEvent.contextMenu(tabs()[0]!);
    const moveToGroup = await screen.findByRole('menuitem', { name: 'Move to group' });
    fireEvent.mouseEnter(moveToGroup);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'New group…' }));

    fireEvent.change(await screen.findByRole('textbox', { name: 'Group name' }), {
      target: { value: 'Docs' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create group' }));

    const chip = await screen.findByRole('button', { name: 'Docs tab group' });
    expect(chip.getAttribute('aria-expanded')).toBe('true');

    // Double-click renames in place; Enter commits.
    fireEvent.doubleClick(chip);
    const rename = screen.getByRole('textbox', { name: 'Group name' });
    fireEvent.change(rename, { target: { value: 'Reading' } });
    fireEvent.keyDown(rename, { key: 'Enter' });
    const renamed = await screen.findByRole('button', { name: 'Reading tab group' });

    fireEvent.click(renamed);
    expect(
      screen.getByRole('button', { name: 'Reading tab group' }).getAttribute('aria-expanded'),
    ).toBe('false');
    expect(tabs()).toHaveLength(0);
  });
});

describe('closing the pane', () => {
  it('lets go of pointer capture in the same render that starts the fade', () => {
    const view = renderPane(true);
    const pane = () => screen.getByRole('dialog', { name: 'Browser' });
    expect(pane().className).toContain('pointer-events-auto');

    view.rerender(<BrowserPane shown={false} />);

    // `opacity-0` marks the first commit of the exit; `pointer-events-none` has to be on the
    // same commit or the content beneath stays unclickable for the whole transition.
    expect(pane().className).toContain('opacity-0');
    expect(pane().className).toContain('pointer-events-none');
    expect(pane().className).not.toContain('pointer-events-auto');
  });

  it('hides the native page, even in the side-by-side layout (Mod+B)', async () => {
    useUiStore.setState({ browserLayout: 'right' });
    useBrowserStore.setState({ tabs: [pageTab('tab-1')], activeTabId: 'tab-1' });
    const view = renderPane(true);
    await waitFor(() =>
      expect(setVisibleMock.mock.calls.some(([arg]) => arg.visible === true)).toBe(true),
    );

    view.rerender(<BrowserPane shown={false} />);

    await waitFor(() =>
      expect(setVisibleMock).toHaveBeenLastCalledWith({ tabId: 'tab-1', visible: false }),
    );
  });
});
