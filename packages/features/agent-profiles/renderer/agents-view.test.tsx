// vitest/jsdom: tab roles, keyboard and focus over a mock bridge; no real layout is needed.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useToastStore, type PageDetachGuard } from '@midnite/studio-frame';

import { AgentsView } from './agents-view';
import { mockBridge, mountWith } from './test-harness';
import { profileFixture } from './testing';

afterEach(() => {
  cleanup();
  useToastStore.getState().clearToasts();
  vi.unstubAllGlobals();
  delete (window as { midniteStudio?: unknown }).midniteStudio;
});

describe('AgentsView', () => {
  it('has three tabs, opens on Your agents and counts the agents', async () => {
    mockBridge([profileFixture({ id: 'profile-a', name: 'Alpha' }), profileFixture({ id: 'profile-b', name: 'Bravo' })]);
    mountWith(<AgentsView />);
    expect(screen.getByRole('tablist', { name: 'Agents' })).toBeTruthy();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Your agents', 'Builder', 'Info']);
    expect(screen.getByTestId('agents-tab-list').getAttribute('aria-selected')).toBe('true');
    await screen.findByText('2 agents');
  });

  it('places the Agents icon button left of the tabs and the count on the far right with no redundant title', async () => {
    mockBridge([profileFixture({ id: 'profile-a', name: 'Alpha' })]);
    const Mark = ({ role }: { role: string }) => (
      <button type="button" data-testid="agents-detach-mark" aria-label={`Detach ${role} into its own window`} />
    );
    mountWith(<AgentsView />, {}, { PageDetachMark: Mark });

    expect(screen.queryByRole('heading', { name: 'Agents' })).toBeNull();

    const header = screen.getByTestId('agents-header');
    const mark = within(header).getByTestId('agents-detach-mark');
    const tablist = within(header).getByRole('tablist', { name: 'Agents' });
    const count = await within(header).findByTestId('agents-count');

    expect(mark.getAttribute('aria-label')).toBe('Detach agents into its own window');
    expect(count.textContent).toBe('1 agent');
    expect(count.className).toContain('ml-auto');
    expect(Array.from(header.children)).toEqual([mark, tablist, count]);
    expect(within(tablist).getAllByRole('tab')).toHaveLength(3);
  });

  it('hides the header count when the panel narrows below 480px', async () => {
    let callback: ResizeObserverCallback = () => undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ResizeObserverCallback) {
          callback = cb;
        }
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    mockBridge([profileFixture({ id: 'profile-a', name: 'Alpha' }), profileFixture({ id: 'profile-b', name: 'Bravo' })]);
    mountWith(<AgentsView />);

    await screen.findByTestId('agents-count');
    act(() => callback([{ contentRect: { width: 479 } } as ResizeObserverEntry], {} as ResizeObserver));
    expect(screen.queryByTestId('agents-count')).toBeNull();
    act(() => callback([{ contentRect: { width: 480 } } as ResizeObserverEntry], {} as ResizeObserver));
    expect(screen.getByTestId('agents-count').textContent).toBe('2 agents');
  });

  it('moves between tabs with the arrow keys, Home and End', () => {
    mockBridge([]);
    mountWith(<AgentsView />);
    const list = screen.getByTestId('agents-tab-list');
    list.focus();
    fireEvent.keyDown(list, { key: 'ArrowRight' });
    expect(screen.getByTestId('agents-tab-builder').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(screen.getByTestId('agents-tab-builder'));
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(screen.getByTestId('agents-tab-info').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(screen.getByTestId('agents-tab-list').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(screen.getByTestId('agents-tab-info').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    expect(screen.getByTestId('agents-tab-list').getAttribute('aria-selected')).toBe('true');
  });

  it('Edit on a card selects the Builder with that profile and focuses its name input', async () => {
    mockBridge([profileFixture({ id: 'profile-a', name: 'Alpha' })]);
    mountWith(<AgentsView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Alpha' }));
    expect(screen.getByTestId('agents-tab-builder').getAttribute('aria-selected')).toBe('true');
    const input = screen.getByTestId('builder-name') as HTMLInputElement;
    expect(input.value).toBe('Alpha');
    await waitFor(() => expect(document.activeElement).toBe(input));
  });

  it('a template opens the Builder on an unsaved draft', async () => {
    mockBridge([]);
    mountWith(<AgentsView />);
    fireEvent.click(await screen.findByTestId('agents-empty-template-builder'));
    expect((screen.getByTestId('builder-name') as HTMLInputElement).value).toBe('Builder');
    expect(screen.getByText(/not saved yet/)).toBeTruthy();
  });

  it('shows the Info tab', () => {
    mockBridge([]);
    mountWith(<AgentsView />);
    fireEvent.click(screen.getByTestId('agents-tab-info'));
    expect(screen.getByTestId('agents-info')).toBeTruthy();
  });

  it('shows a dot on the Builder tab while the draft has unsaved changes, and names it', async () => {
    mockBridge([profileFixture({ id: 'profile-a', name: 'Alpha' })]);
    mountWith(<AgentsView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Alpha' }));
    expect(screen.getByRole('tab', { name: 'Builder' })).toBeTruthy();
    fireEvent.change(screen.getByTestId('builder-name'), { target: { value: 'Beta' } });
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Builder, unsaved changes' })).toBeTruthy());
  });

  it('asks before leaving the Builder with unsaved changes, and stays on Cancel', async () => {
    mockBridge([profileFixture({ id: 'profile-a', name: 'Alpha' })]);
    const { confirm } = mountWith(<AgentsView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Alpha' }));
    fireEvent.change(screen.getByTestId('builder-name'), { target: { value: 'Beta' } });
    await screen.findByRole('tab', { name: 'Builder, unsaved changes' });
    fireEvent.click(screen.getByTestId('agents-tab-info'));
    expect(confirm).toHaveBeenCalledTimes(1);
    const request = confirm.mock.calls[0]![0];
    expect(request).toMatchObject({ title: 'Discard changes to Beta?', confirmLabel: 'Discard', danger: true });
    expect(screen.getByTestId('agents-tab-builder').getAttribute('aria-selected')).toBe('true');
    request.onConfirm();
    await waitFor(() => expect(screen.getByTestId('agents-tab-info').getAttribute('aria-selected')).toBe('true'));
  });

  it('Save toasts, returns to Your agents and asks nothing', async () => {
    mockBridge([profileFixture({ id: 'profile-a', name: 'Alpha' })]);
    const { confirm } = mountWith(<AgentsView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Alpha' }));
    fireEvent.change(screen.getByTestId('builder-name'), { target: { value: 'Beta' } });
    fireEvent.click(screen.getByTestId('builder-save'));
    await waitFor(() => expect(screen.getByTestId('agents-tab-list').getAttribute('aria-selected')).toBe('true'));
    expect(document.activeElement).toBe(screen.getByTestId('agents-tab-list'));
    expect(screen.queryByTestId('builder-name')).toBeNull();
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual(['Saved Beta.']);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('a refused save stays in the Builder', async () => {
    const bridge = mockBridge([profileFixture({ id: 'profile-a', name: 'Alpha' })]);
    mountWith(<AgentsView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Alpha' }));
    fireEvent.change(screen.getByTestId('builder-name'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('builder-save'));
    expect(bridge.save).not.toHaveBeenCalled();
    expect(screen.getByTestId('agents-tab-builder').getAttribute('aria-selected')).toBe('true');
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('does not ask when nothing changed', async () => {
    mockBridge([profileFixture({ id: 'profile-a', name: 'Alpha' })]);
    const { confirm } = mountWith(<AgentsView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Alpha' }));
    fireEvent.click(screen.getByTestId('agents-tab-info'));
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByTestId('agents-info')).toBeTruthy();
  });

  it('the detach mark asks first while the Builder has unsaved changes (#1697)', async () => {
    mockBridge([profileFixture({ id: 'profile-a', name: 'Alpha' })]);
    let guard: PageDetachGuard | undefined;
    const Mark = ({ beforeAction }: { beforeAction?: PageDetachGuard }) => {
      guard = beforeAction;
      return null;
    };
    const { confirm } = mountWith(<AgentsView />, {}, { PageDetachMark: Mark });
    const proceed = vi.fn();
    guard!('dock', proceed);
    expect(proceed).toHaveBeenCalledTimes(1); // nothing unsaved: at once
    expect(confirm).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit Alpha' }));
    fireEvent.change(screen.getByTestId('builder-name'), { target: { value: 'Beta' } });
    await screen.findByRole('tab', { name: 'Builder, unsaved changes' });
    proceed.mockClear();

    guard!('focus', proceed);
    expect(proceed).toHaveBeenCalledTimes(1);
    proceed.mockClear();

    guard!('dock', proceed);
    expect(confirm.mock.calls[0]![0]).toMatchObject({ title: 'Discard changes to Beta?', confirmLabel: 'Discard', danger: true });
    expect(proceed).not.toHaveBeenCalled();
    act(() => confirm.mock.calls[0]![0].onConfirm());
    expect(proceed).toHaveBeenCalledTimes(1);
  });

  it('detaching with unsaved changes says the new window starts without them (#1697)', async () => {
    mockBridge([profileFixture({ id: 'profile-a', name: 'Alpha' })]);
    let guard: PageDetachGuard | undefined;
    const Mark = ({ beforeAction }: { beforeAction?: PageDetachGuard }) => {
      guard = beforeAction;
      return null;
    };
    const { confirm } = mountWith(<AgentsView />, {}, { PageDetachMark: Mark });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Alpha' }));
    fireEvent.change(screen.getByTestId('builder-name'), { target: { value: 'Beta' } });
    await screen.findByRole('tab', { name: 'Builder, unsaved changes' });
    const proceed = vi.fn();
    guard!('detach', proceed);
    const request = confirm.mock.calls[0]![0];
    expect(request).toMatchObject({ confirmLabel: 'Open window', danger: false });
    expect(request.body).toContain('Beta');
    expect(proceed).not.toHaveBeenCalled();
    request.onConfirm();
    expect(proceed).toHaveBeenCalledTimes(1);
  });
});
