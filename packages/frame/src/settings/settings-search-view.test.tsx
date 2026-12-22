import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { CHORDS_PAGE_ID, type SettingsPageDef } from './settings-pages';
import { SettingsView } from './settings-view';

/**
 * The settings sidebar's search, end to end in jsdom: filtering, highlight marks, the empty state,
 * the keyboard and opening a hit. jsdom is enough — the reveal's scroll is a call, not a layout fact,
 * so nothing here needs a real browser.
 */

function TerminalPage() {
  return (
    <div data-settings-section="memory">
      <h3>Memory</h3>
      <label data-setting-key="terminalScrollback">
        Scrollback <input />
      </label>
    </div>
  );
}

const pages: SettingsPageDef[] = [
  {
    id: 'appearance',
    label: 'Appearance',
    group: 'general',
    scope: 'app',
    Page: () => <p>appearance body</p>,
  },
  {
    id: CHORDS_PAGE_ID,
    label: 'Keyboard shortcuts',
    group: 'general',
    scope: 'app',
    Page: () => <p>chords body</p>,
  },
  { id: 'terminal', label: 'Terminal', group: 'tools', scope: 'app', Page: TerminalPage },
];

const specs = [
  {
    key: 'terminalScrollback',
    label: 'Scrollback lines',
    help: 'How many lines of history each terminal keeps.',
    aliases: ['buffer'],
    page: 'terminal' as const,
    section: 'memory',
  },
];

const input = () => screen.getByRole('combobox', { name: 'Search settings' });
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const heading = () => screen.getByRole('heading', { level: 2 }).textContent;

describe('Settings sidebar search', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('filters the sidebar to matching pages and their entries, marking the matched runs', () => {
    render(<SettingsView pages={pages} searchSpecs={specs} />);
    type('scroll');
    const results = screen.getByRole('listbox', { name: 'Settings search results' });
    const options = within(results).getAllByRole('option');
    expect(options.map((o) => o.getAttribute('aria-label'))).toEqual([
      'Terminal',
      'Memory › Scrollback lines',
    ]);
    const marks = [...results.querySelectorAll('mark')].map((m) => m.textContent);
    expect(marks).toEqual(['Scroll']);
    // The page list is gone while searching.
    expect(screen.queryByRole('button', { name: 'General & UI' })).toBeNull();
  });

  it('finds pages by synonyms and descriptions', () => {
    render(<SettingsView pages={pages} searchSpecs={specs} />);
    type('dark');
    expect(screen.getAllByRole('option').map((o) => o.getAttribute('aria-label'))).toEqual([
      'Appearance',
    ]);
    type('shortcut');
    expect(screen.getAllByRole('option').map((o) => o.getAttribute('aria-label'))).toEqual([
      'Keyboard shortcuts',
    ]);
    type('history');
    const row = screen.getByRole('option', { name: 'Memory › Scrollback lines' });
    // The description explains the hit, with its own mark.
    expect(row.textContent).toContain('How many lines of history');
    expect([...row.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['history']);
  });

  it('says so when nothing matches', () => {
    render(<SettingsView pages={pages} searchSpecs={specs} />);
    type('qwxz');
    expect(screen.getByRole('status').textContent).toBe('No results for “qwxz”');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('clears with Esc and with the clear button, bringing the page list back', () => {
    render(<SettingsView pages={pages} searchSpecs={specs} />);
    type('term');
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect((input() as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: 'General & UI' })).toBeTruthy();
    type('term');
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect((input() as HTMLInputElement).value).toBe('');
  });

  it('moves through results with the arrows and opens one with Enter', () => {
    render(<SettingsView pages={pages} searchSpecs={specs} />);
    expect(heading()).toBe('Appearance');
    type('terminal');
    const first = screen.getAllByRole('option')[0] as HTMLElement;
    expect(first.getAttribute('aria-selected')).toBe('true');
    expect(input().getAttribute('aria-activedescendant')).toBe(first.id);
    fireEvent.keyDown(input(), { key: 'ArrowUp' });
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(heading()).toBe('Terminal');
  });

  it("rings the new page's section, not a same-named one on the page being left", async () => {
    vi.useFakeTimers();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = vi.fn();
    onTestFinished(() => {
      Element.prototype.scrollIntoView = original;
    });
    const withMemory: SettingsPageDef[] = [
      {
        id: 'browser',
        label: 'Browser',
        group: 'tools',
        scope: 'app',
        Page: () => (
          <div data-settings-section="memory" data-testid="browser-memory">
            <button type="button" aria-expanded={false}>
              Memory
            </button>
          </div>
        ),
      },
      ...pages,
    ];
    render(<SettingsView pages={withMemory} searchSpecs={specs} />);
    expect(heading()).toBe('Browser');
    type('memory');
    // A section-only hit: Terminal › Memory, while Browser (which also has a "memory" section) is open.
    fireEvent.click(
      document.querySelector(
        '[data-settings-search-entry="section:terminal:memory"]',
      ) as HTMLElement,
    );
    expect(heading()).toBe('Terminal');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    const section = document.querySelector('[data-settings-section="memory"]') as HTMLElement;
    expect(screen.queryByTestId('browser-memory')).toBeNull();
    expect(section.classList.contains('settings-section-highlight')).toBe(true);
  });

  it('opens a hit on click, then scrolls to its control and rings it', async () => {
    vi.useFakeTimers();
    const scroll = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scroll;
    onTestFinished(() => {
      Element.prototype.scrollIntoView = original;
    });
    const onPageChange = vi.fn();
    const { rerender } = render(
      <SettingsView
        pages={pages}
        searchSpecs={specs}
        onPageChange={onPageChange}
        activePage="appearance"
      />,
    );
    type('scrollback');
    fireEvent.click(screen.getByRole('option', { name: 'Memory › Scrollback lines' }));
    expect(onPageChange).toHaveBeenCalledWith('terminal');
    rerender(
      <SettingsView
        pages={pages}
        searchSpecs={specs}
        onPageChange={onPageChange}
        activePage="terminal"
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    const control = document.querySelector(
      '[data-setting-key="terminalScrollback"]',
    ) as HTMLElement;
    expect(scroll).toHaveBeenCalled();
    expect(control.classList.contains('setting-control-highlight')).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(control.classList.contains('setting-control-highlight')).toBe(false);
    // The query stays, macOS-style, so the next hit is one click away.
    expect((input() as HTMLInputElement).value).toBe('scrollback');
  });
});
