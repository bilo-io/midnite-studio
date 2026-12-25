import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FrameChromeProvider, type FrameMenuEntry } from '@midnite/studio-frame';

import { SCIENCE_CHROME } from '../compose/science-chrome';
import { scienceUiStore } from '../science-ui-store';
import { NotebooksView } from './notebooks-view';

const summary = (id: string, title: string, discipline: string, updatedAt = '2026-01-01T00:00:00.000Z') => ({
  id,
  title,
  discipline,
  updatedAt,
  cellCount: 1,
});

const fullNotebook = (id: string, title: string, discipline: string) => ({
  version: 1 as const,
  id,
  title,
  discipline,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  cells: [{ kind: 'markdown' as const, id: 'c-aaaaaaaa', source: `# ${title}` }],
});

const list = vi.fn();
const read = vi.fn();
const create = vi.fn();
const openMenu = vi.fn<(point: { clientX: number; clientY: number }, items: FrameMenuEntry[]) => void>();

const chrome = {
  ...SCIENCE_CHROME,
  useDialogs: () => ({
    ...SCIENCE_CHROME.useDialogs(),
    openMenu,
  }),
};

function mount() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FrameChromeProvider chrome={chrome}>
        <NotebooksView onView={() => undefined} />
      </FrameChromeProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  list.mockReset();
  read.mockReset();
  create.mockReset();
  openMenu.mockReset();
  scienceUiStore().setState({
    v: 2,
    lastNotebookId: null,
    openNotebookIds: [],
    pinnedIds: [],
    sortBy: 'updated',
  });
  window.midniteStudio = {
    science: { list, read, create },
  } as unknown as typeof window.midniteStudio;
});
afterEach(() => {
  cleanup();
  window.midniteStudio = undefined;
});

describe('NotebooksView', () => {
  it('lists notebooks, filters by discipline with count badges, and notes quarantined files', async () => {
    list.mockResolvedValue({
      ok: true,
      value: {
        notebooks: [
          summary('nb-aaaaaaaaaaaa', 'Orbits', 'physics'),
          summary('nb-bbbbbbbbbbbb', 'Benzene', 'chemistry'),
        ],
        quarantined: 2,
      },
    });
    mount();
    await waitFor(() => expect(screen.getByText('Orbits')).toBeTruthy());
    expect(screen.getByText('2 notebook files could not be read and were set aside')).toBeTruthy();

    const filterGroup = screen.getByRole('group', { name: 'Discipline filter' });
    const chemBtn = within(filterGroup).getByRole('button', { name: /chemistry/i });
    expect(chemBtn.textContent).toContain('1');
    fireEvent.click(chemBtn);
    expect(screen.queryByText('Orbits')).toBeNull();
    expect(screen.getByText('Benzene')).toBeTruthy();
    expect(screen.getByText('Select a notebook')).toBeTruthy();
  });

  it('filters notebooks by search and sorts by recent, title, or discipline', async () => {
    list.mockResolvedValue({
      ok: true,
      value: {
        notebooks: [
          summary('nb-1', 'Zeta', 'biology', '2026-01-03T00:00:00.000Z'),
          summary('nb-2', 'Alpha', 'physics', '2026-01-01T00:00:00.000Z'),
          summary('nb-3', 'Beta', 'chemistry', '2026-01-02T00:00:00.000Z'),
        ],
        quarantined: 0,
      },
    });
    mount();
    await waitFor(() => expect(screen.getByText('Zeta')).toBeTruthy());

    const rowIds = () =>
      [...document.querySelectorAll('li[data-notebook-id]')].map((el) => el.getAttribute('data-notebook-id'));
    expect(rowIds()).toEqual(['nb-1', 'nb-3', 'nb-2']);

    fireEvent.change(screen.getByLabelText('Sort notebooks'), { target: { value: 'title' } });
    expect(rowIds()).toEqual(['nb-2', 'nb-3', 'nb-1']);

    fireEvent.change(screen.getByLabelText('Sort notebooks'), { target: { value: 'discipline' } });
    expect(rowIds()).toEqual(['nb-1', 'nb-3', 'nb-2']);

    fireEvent.change(screen.getByLabelText('Search notebooks'), { target: { value: 'chem' } });
    expect(rowIds()).toEqual(['nb-3']);
  });

  it('pins and duplicates notebooks via context menu', async () => {
    const items = [
      summary('nb-1', 'First', 'physics', '2026-01-02T00:00:00.000Z'),
      summary('nb-2', 'Second', 'chemistry', '2026-01-01T00:00:00.000Z'),
    ];
    list.mockResolvedValue({ ok: true, value: { notebooks: items, quarantined: 0 } });
    read.mockResolvedValue({ ok: true, value: { notebook: fullNotebook('nb-2', 'Second', 'chemistry') } });
    create.mockResolvedValue({ ok: true, value: { notebook: fullNotebook('nb-3', 'Second (copy)', 'chemistry') } });

    mount();
    await waitFor(() => expect(screen.getByText('Second')).toBeTruthy());

    fireEvent.contextMenu(screen.getByRole('button', { name: /Second/i }));
    expect(openMenu).toHaveBeenCalledTimes(1);
    const menuItems = openMenu.mock.calls[0]![1];
    const pinItem = menuItems.find((m) => 'label' in m && m.label === 'Pin');
    expect(pinItem).toBeDefined();
    if (pinItem && 'onSelect' in pinItem) pinItem.onSelect();

    await waitFor(() => {
      const rowIds = [...document.querySelectorAll('li[data-notebook-id]')].map((el) =>
        el.getAttribute('data-notebook-id'),
      );
      expect(rowIds).toEqual(['nb-2', 'nb-1']);
    });

    const dupItem = menuItems.find((m) => 'label' in m && m.label === 'Duplicate');
    expect(dupItem).toBeDefined();
    if (dupItem && 'onSelect' in dupItem) dupItem.onSelect();

    await waitFor(() => {
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Second (copy)', discipline: 'chemistry' }),
      );
    });
  });

  it('opens and closes notebooks in the tab bar', async () => {
    list.mockResolvedValue({
      ok: true,
      value: {
        notebooks: [
          summary('nb-1', 'Orbits', 'physics'),
          summary('nb-2', 'Benzene', 'chemistry'),
        ],
        quarantined: 0,
      },
    });
    read.mockImplementation(({ id }: { id: string }) =>
      Promise.resolve({ ok: true, value: { notebook: fullNotebook(id, id === 'nb-1' ? 'Orbits' : 'Benzene', 'physics') } }),
    );
    mount();
    await waitFor(() => expect(screen.getByText('Orbits')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /Orbits/i }));
    fireEvent.click(screen.getByRole('button', { name: /Benzene/i }));

    const tabBar = await screen.findByTestId('notebook-tab-bar');
    expect(tabBar.querySelectorAll('[role="tab"]').length).toBe(2);
    expect(screen.getByRole('tab', { name: 'Benzene' }).getAttribute('aria-selected')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Close Benzene' }));
    expect(tabBar.querySelectorAll('[role="tab"]').length).toBe(1);
    expect(screen.getByRole('tab', { name: 'Orbits' }).getAttribute('aria-selected')).toBe('true');
  });

  it('shows an error banner with Retry', async () => {
    list.mockResolvedValueOnce({ ok: false, kind: 'error', message: 'boom' });
    list.mockResolvedValue({ ok: true, value: { notebooks: [], quarantined: 0 } });
    mount();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('boom'));
    fireEvent.click(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getByText('No notebooks yet')).toBeTruthy());
  });
});

describe('Import', () => {
  const importNotebook = vi.fn();
  const go = async () => {
    list.mockResolvedValue({ ok: true, value: { notebooks: [], quarantined: 0 } });
    Object.assign(window.midniteStudio!.science!, { importNotebook });
    mount();
    await screen.findByText('No notebooks yet');
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
  };

  it('creates a notebook from the picked file and opens it', async () => {
    importNotebook.mockResolvedValue({ ok: true, value: { name: 'lab.md', format: 'md', text: '# Lab\n\nHello' } });
    const made = fullNotebook('nb-eeeeeeeeeeee', 'Lab', 'general');
    create.mockResolvedValue({ ok: true, value: { notebook: made } });
    await go();
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0]![0]).toMatchObject({ title: 'Lab', cells: [{ kind: 'markdown', source: 'Hello' }] });
    await waitFor(() => expect(scienceUiStore().getState().openNotebookIds).toContain('nb-eeeeeeeeeeee'));
  });

  it('says why a file was refused, creates nothing, and can be dismissed', async () => {
    importNotebook.mockResolvedValue({ ok: true, value: { name: 'x.ipynb', format: 'ipynb', text: '{oops' } });
    await go();
    expect((await screen.findByRole('alert')).textContent).toContain('Not imported — That file is not valid JSON');
    expect(create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does nothing when the picker is cancelled', async () => {
    importNotebook.mockResolvedValue({ ok: true, value: { cancelled: true } });
    await go();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Import' })).toHaveProperty('disabled', false));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });
});
