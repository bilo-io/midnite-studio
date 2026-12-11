// vitest/jsdom: switches, prompts and the delete confirm are DOM and store behaviour — no real browser needed.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFrameChrome, FrameChromeProvider, useFeatureTogglesStore } from '@midnite/studio-frame';
import { FEATURE_TOGGLE_IDS, featureToggle } from '@midnite/studio-shared';

import { CORE_NAV_ITEMS, RAIL_GROUP_KEYS, RAIL_GROUPS } from '../../../components/nav-groups';
import { useUiStore } from '../../../store/ui-store';
import { FeaturesPage, featurePageSections, featureRowDescription, PANELS_SECTION_KEY } from './features-page';

type Confirm = { title: string; onConfirm: () => void; warnings?: string[]; blastRadius?: { count: number } | null };

const confirm = vi.fn<(request: Confirm) => void>();
const describeData = vi.fn();
const deleteData = vi.fn();

function renderPage() {
  const chrome = createFrameChrome({
    useDialogs: () => ({ confirm, notify: vi.fn(), setBlastRadius: vi.fn(), close: vi.fn() }),
  } as never).chrome;
  return render(
    <FrameChromeProvider chrome={chrome}>
      <FeaturesPage />
    </FrameChromeProvider>,
  );
}

const switchFor = (label: string) => screen.getByRole('switch', { name: new RegExp(`^${label}`) }) as HTMLInputElement;

describe('Settings ▸ Features (Phase 135 Theme D)', () => {
  beforeEach(() => {
    useFeatureTogglesStore.setState({ disabled: [] });
    confirm.mockReset();
    describeData.mockReset();
    deleteData.mockReset();
    (window as unknown as { midniteStudio: unknown }).midniteStudio = { features: { describeData, deleteData } };
  });
  afterEach(() => {
    cleanup();
    delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
  });

  it('lists every feature on by default, grouped, with the always-on three', () => {
    renderPage();
    expect(switchFor('Councils').checked).toBe(true);
    expect(switchFor('Media').checked).toBe(true);
    expect(screen.getByText('Always on')).toBeTruthy();
    expect(screen.getByText('Terminal')).toBeTruthy();
    expect(featureRowDescription('councils')).toMatch(/Needs Chats\./);
    expect(featureRowDescription('chats')).toMatch(/Councils needs this\./);
  });

  it('switches a feature with no dependents straight off', () => {
    renderPage();
    fireEvent.click(switchFor('Notes'));
    expect(confirm).not.toHaveBeenCalled();
    expect(useFeatureTogglesStore.getState().disabled).toEqual(['notes']);
  });

  it('asks before switching off a feature others need, naming them', () => {
    renderPage();
    fireEvent.click(switchFor('Chats'));
    expect(useFeatureTogglesStore.getState().disabled).toEqual([]);
    expect(confirm).toHaveBeenCalledTimes(1);
    const request = confirm.mock.calls[0]![0];
    expect(request.title).toBe('Turn off Chats?');
    request.onConfirm();
    expect(useFeatureTogglesStore.getState().disabled).toEqual(['chats', 'councils']);
  });

  it('turning on a dependent turns on what it needs, and says so', () => {
    useFeatureTogglesStore.setState({ disabled: ['chats', 'councils'] });
    renderPage();
    fireEvent.click(switchFor('Councils'));
    expect(useFeatureTogglesStore.getState().disabled).toEqual([]);
    expect(screen.getByRole('status').textContent).toMatch(/Turned on Chats too/);
  });

  it("deletes an off feature's data through the destructive confirm", async () => {
    useFeatureTogglesStore.setState({ disabled: ['councils'] });
    describeData.mockResolvedValue({ files: [{ path: 'councils.json', bytes: 2048 }] });
    deleteData.mockResolvedValue({ ok: true, removedFiles: 1, removedBytes: 2048 });
    renderPage();
    expect(screen.queryByTestId('feature-delete-chats')).toBeNull();
    fireEvent.click(screen.getByTestId('feature-delete-councils'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    const request = confirm.mock.calls[0]![0];
    expect(describeData).toHaveBeenCalledWith({ feature: 'councils' });
    expect(request.blastRadius?.count).toBe(1);
    expect(request.warnings?.[0]).toMatch(/2\.0 KB/);
    request.onConfirm();
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/moved to the Trash/));
    expect(deleteData).toHaveBeenCalledWith({ feature: 'councils' });
  });

  describe('follows the rail', () => {
    const sectionKeys = () =>
      [...document.querySelectorAll('[data-feature-group]')].map((el) => el.getAttribute('data-feature-group'));

    it('has the rail\'s groups, in the rail\'s order, then Panels and tools — and no Browser group', () => {
      useUiStore.setState({ navGroupOrder: [...RAIL_GROUP_KEYS] });
      renderPage();
      expect(sectionKeys()).toEqual(['core', ...RAIL_GROUP_KEYS, PANELS_SECTION_KEY]);
      expect(sectionKeys()).not.toContain('browser');
    });

    it("follows the user's group order on the rail", () => {
      const order = [...RAIL_GROUP_KEYS].reverse();
      useUiStore.setState({ navGroupOrder: order });
      renderPage();
      expect(sectionKeys()).toEqual(['core', ...order, PANELS_SECTION_KEY]);
      useUiStore.setState({ navGroupOrder: [...RAIL_GROUP_KEYS] });
    });

    it("names every rail row in its own group's section, under the rail's group title", () => {
      renderPage();
      for (const group of [{ key: 'core', title: 'Core', items: CORE_NAV_ITEMS }, ...RAIL_GROUPS]) {
        const section = document.querySelector(`[data-feature-group="${group.key}"]`);
        expect(section, group.key).not.toBeNull();
        // A row is named by its switch, its switch's "On the rail:" note, a follows row, or the Always on line.
        for (const item of group.items) expect(section!.textContent, `${group.key} ▸ ${item.label}`).toContain(item.label);
      }
      expect(featurePageSections(RAIL_GROUP_KEYS).map((s) => s.title)).toEqual(['Core', ...RAIL_GROUPS.map((g) => g.title), 'Panels and tools']);
    });

    it('draws every switch exactly once, and the browser pane switch under Panels and tools', () => {
      renderPage();
      for (const id of FEATURE_TOGGLE_IDS) expect(screen.getAllByTestId(`feature-switch-${id}`), id).toHaveLength(1);
      const panels = document.querySelector(`[data-feature-group="${PANELS_SECTION_KEY}"]`)!;
      expect(panels.querySelector('[data-testid="feature-switch-browser"]')).not.toBeNull();
      const railViews = new Set<string>([...CORE_NAV_ITEMS, ...RAIL_GROUPS.flatMap((g) => g.items)].map((item) => item.view));
      for (const id of FEATURE_TOGGLE_IDS) {
        const inPanels = panels.querySelector(`[data-testid="feature-switch-${id}"]`) !== null;
        expect(inPanels, id).toBe(!featureToggle(id).views.some((view) => railViews.has(view)));
      }
    });

    it("shows Media's switch under Media, and its GameDev rows as following it", () => {
      const sections = featurePageSections(RAIL_GROUP_KEYS);
      expect(sections.find((s) => s.key === 'media')!.toggles.map((t) => t.id)).toEqual(['media']);
      expect(sections.find((s) => s.key === 'gamedev')!.follows).toEqual([
        { id: 'media', railLabels: ['Assets', 'Environments', 'Game Engine'] },
      ]);
      // Dragging GameDev above Media on the rail does not move the switch.
      const dragged = featurePageSections(['gamedev', 'media']);
      expect(dragged.find((s) => s.key === 'media')!.toggles.map((t) => t.id)).toEqual(['media']);
      expect(sections.find((s) => s.key === 'science')!.toggles.map((t) => t.id)).toEqual(['science']);
      expect(sections.find((s) => s.key === 'health')!.toggles.map((t) => t.id)).toEqual(['health']);
      expect(sections.find((s) => s.key === 'core')!.alwaysOn).toEqual(['Dashboard']);
    });
  });
});
