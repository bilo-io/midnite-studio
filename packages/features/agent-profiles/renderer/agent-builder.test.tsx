// vitest/jsdom: form behaviour, roles and the mocked bridge. Real layout (sticky, columns) is judged on screen.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useToastStore } from '@midnite/studio-frame';

import { AgentBuilder } from './agent-builder';
import type { AgentProfilesHost } from './host';
import { mockBridge, mountWith, rosterWithout } from './test-harness';
import { profileFixture } from './testing';

afterEach(() => {
  cleanup();
  useToastStore.getState().clearToasts();
  vi.restoreAllMocks();
  delete (window as { matchMedia?: unknown }).matchMedia;
  delete (window as { midniteStudio?: unknown }).midniteStudio;
});

const noop = (): void => undefined;
const props = (overrides: Partial<Parameters<typeof AgentBuilder>[0]> = {}) => ({
  profile: profileFixture({ id: 'profile-a', name: 'Alpha', updatedAt: 5 }),
  isNew: false,
  onDirtyChange: noop,
  onSaved: noop,
  onDone: noop,
  ...overrides,
});
const name = (): HTMLInputElement => screen.getByTestId('builder-name') as HTMLInputElement;
const type = (el: HTMLElement, value: string): void => void fireEvent.change(el, { target: { value } });
const saveButton = (): HTMLButtonElement => screen.getByTestId('builder-save') as HTMLButtonElement;
const go = (step: string): void => void fireEvent.click(screen.getByTestId(`builder-step-${step}`));

const hostWith = (over: Partial<AgentProfilesHost> = {}): Partial<AgentProfilesHost> => ({
  useMcpTools: () => [
    { id: 'game_list', title: 'List repos', description: 'Lists repos.' },
    { id: 'game_create', title: 'Open repo', description: 'Opens a repo.' },
  ],
  ...over,
});

describe('AgentBuilder', () => {
  it('focuses the name and starts clean, with Save disabled', () => {
    mockBridge([]);
    mountWith(<AgentBuilder {...props()} />, hostWith());
    expect(name().value).toBe('Alpha');
    expect(document.activeElement).toBe(name());
    expect(saveButton().disabled).toBe(true);
  });

  it('saves the draft with expectedUpdatedAt set to the stored updatedAt', async () => {
    const bridge = mockBridge([]);
    const onSaved = vi.fn();
    mountWith(<AgentBuilder {...props({ onSaved })} />, hostWith());
    type(name(), 'Beta');
    expect(saveButton().disabled).toBe(false);
    fireEvent.click(saveButton());
    await waitFor(() => expect(bridge.save).toHaveBeenCalled());
    expect(bridge.save.mock.calls[0]![0]).toMatchObject({ profile: { id: 'profile-a', name: 'Beta' }, expectedUpdatedAt: 5 });
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual(['Saved Beta.']);
  });

  it('sends expectedUpdatedAt null for a new agent, which Save accepts untouched', async () => {
    const bridge = mockBridge([]);
    mountWith(<AgentBuilder {...props({ isNew: true })} />, hostWith());
    expect(screen.getByText('This agent is not saved yet.')).toBeTruthy();
    fireEvent.click(saveButton());
    await waitFor(() => expect(bridge.save).toHaveBeenCalled());
    expect(bridge.save.mock.calls[0]![0]).toMatchObject({ expectedUpdatedAt: null });
  });

  it('blocks Save on an empty name and shows the message under it', () => {
    const bridge = mockBridge([]);
    mountWith(<AgentBuilder {...props()} />, hostWith());
    type(name(), '   ');
    fireEvent.click(saveButton());
    expect(bridge.save).not.toHaveBeenCalled();
    expect(screen.getByText('Give the agent a name.')).toBeTruthy();
    expect(name().getAttribute('aria-invalid')).toBe('true');
    expect(name().getAttribute('aria-describedby')).toBe('builder-name-error');
  });

  it('says "Pick a colour." for a bad hex and "Keep this under" for a long description', () => {
    mockBridge([]);
    mountWith(<AgentBuilder {...props()} />, hostWith());
    type(screen.getByLabelText('Colour', { selector: '#builder-accent' }), 'purple');
    type(screen.getByLabelText('Description'), 'x'.repeat(281));
    fireEvent.click(saveButton());
    expect(screen.getByText('Pick a colour.')).toBeTruthy();
    expect(screen.getByText('Keep this under 280 characters.')).toBeTruthy();
  });

  it('on conflict opens Reload / Overwrite; Reload replaces the draft with the current copy', async () => {
    const bridge = mockBridge([]);
    const current = profileFixture({ id: 'profile-a', name: 'Elsewhere', updatedAt: 9 });
    bridge.save.mockResolvedValueOnce({ ok: true, value: { status: 'conflict', current } } as never);
    mountWith(<AgentBuilder {...props()} />, hostWith());
    type(name(), 'Mine');
    fireEvent.click(saveButton());
    await screen.findByText('This agent changed elsewhere.');
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(screen.queryByText('This agent changed elsewhere.')).toBeNull());
    expect(name().value).toBe('Elsewhere');
    expect(saveButton().disabled).toBe(true);
  });

  it('Overwrite saves again against the current updatedAt', async () => {
    const bridge = mockBridge([]);
    const current = profileFixture({ id: 'profile-a', name: 'Elsewhere', updatedAt: 9 });
    bridge.save.mockResolvedValueOnce({ ok: true, value: { status: 'conflict', current } } as never);
    mountWith(<AgentBuilder {...props()} />, hostWith());
    type(name(), 'Mine');
    fireEvent.click(saveButton());
    await screen.findByText('This agent changed elsewhere.');
    fireEvent.click(screen.getByRole('button', { name: 'Overwrite' }));
    await waitFor(() => expect(bridge.save).toHaveBeenCalledTimes(2));
    expect(bridge.save.mock.calls[1]![0]).toMatchObject({ profile: { name: 'Mine' }, expectedUpdatedAt: 9 });
  });

  it('resets the model to Default when the new base does not offer it, and announces it', () => {
    mockBridge([]);
    const useModelsFor: AgentProfilesHost['useModelsFor'] = (base) =>
      base === 'claude'
        ? [{ id: 'default', label: 'Default' }, { id: 'opus', label: 'Opus' }]
        : [{ id: 'default', label: 'Default' }];
    mountWith(<AgentBuilder {...props({ profile: profileFixture({ id: 'profile-a', model: 'opus' }) })} />, hostWith({ useModelsFor }));
    go('base');
    expect((screen.getByLabelText('Model') as HTMLSelectElement).value).toBe('opus');
    fireEvent.change(screen.getByLabelText('Base CLI'), { target: { value: 'codex' } });
    expect((screen.getByLabelText('Model') as HTMLSelectElement).value).toBe('default');
    expect(screen.getByTestId('model-note').textContent).toBe('Model reset to Default for Codex.');
    expect(screen.getByTestId('model-note').getAttribute('aria-live')).toBe('polite');
  });

  it('keeps a model the new base still offers', () => {
    mockBridge([]);
    mountWith(<AgentBuilder {...props({ profile: profileFixture({ id: 'profile-a', model: 'default' }) })} />, hostWith());
    go('base');
    fireEvent.change(screen.getByLabelText('Base CLI'), { target: { value: 'codex' } });
    expect(screen.getByTestId('model-note').textContent).toBe('');
  });

  it('lists installed bases first and disables uninstalled ones with their install hint', () => {
    mockBridge([]);
    mountWith(<AgentBuilder {...props()} />, { ...hostWith(), ...rosterWithout(['claude', 'codex']) });
    go('base');
    const options = Array.from((screen.getByLabelText('Base CLI') as HTMLSelectElement).options);
    const firstMissing = options.findIndex((o) => o.textContent!.includes('not installed'));
    expect(firstMissing).toBeGreaterThan(0);
    expect(options.slice(firstMissing).every((o) => o.textContent!.includes('not installed'))).toBe(true);
    const codex = options.find((o) => o.value === 'codex')!;
    expect(codex.disabled).toBe(true);
    expect(codex.textContent).toMatch(/^Codex \(not installed: .+\)$/);
    // The saved base stays selectable even when its CLI has gone.
    expect(options.find((o) => o.value === 'claude')!.disabled).toBe(false);
  });

  it('maps the restrict switch to null, [] and a ticked list', async () => {
    const bridge = mockBridge([]);
    mountWith(<AgentBuilder {...props()} />, hostWith());
    go('tools');
    const restrict = screen.getByRole('switch', { name: 'Restrict midnite tools' }) as HTMLInputElement;
    expect(restrict.checked).toBe(false);
    fireEvent.click(restrict);
    expect(screen.getByText("This agent can't use any midnite tools.")).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /List repos/ }));
    fireEvent.click(saveButton());
    await waitFor(() => expect(bridge.save).toHaveBeenCalledTimes(1));
    expect(bridge.save.mock.calls[0]![0].profile.mcpTools).toEqual(['game_list']);
    fireEvent.click(restrict);
    fireEvent.click(saveButton());
    await waitFor(() => expect(bridge.save).toHaveBeenCalledTimes(2));
    expect(bridge.save.mock.calls[1]![0].profile.mcpTools).toBeNull();
  });

  it('saves [] when restricted with nothing ticked', async () => {
    const bridge = mockBridge([]);
    mountWith(<AgentBuilder {...props()} />, hostWith());
    go('tools');
    fireEvent.click(screen.getByRole('switch', { name: 'Restrict midnite tools' }));
    fireEvent.click(saveButton());
    await waitFor(() => expect(bridge.save).toHaveBeenCalled());
    expect(bridge.save.mock.calls[0]![0].profile.mcpTools).toEqual([]);
  });

  it('filters the tools and selects the visible ones', () => {
    mockBridge([]);
    mountWith(<AgentBuilder {...props({ profile: profileFixture({ id: 'profile-a', mcpTools: [] }) })} />, hostWith());
    go('tools');
    const tools = screen.getByRole('group', { name: 'Tools' });
    type(within(tools).getByPlaceholderText('Filter tools…'), 'open');
    expect(within(tools).queryByRole('checkbox', { name: /List repos/ })).toBeNull();
    fireEvent.click(within(tools).getByRole('button', { name: 'Select all' }));
    expect(within(tools).getByText('1 selected')).toBeTruthy();
    fireEvent.click(within(tools).getByRole('button', { name: 'Select none' }));
    expect(within(tools).getByText('0 selected')).toBeTruthy();
  });

  it.each([
    ['claude', 'Passed to Claude as a system prompt.'],
    ['codex', 'Sent to Codex as the first message of each new session.'],
    ['aider', "Aider can't take a prompt from Midnyte; this text is saved but not sent."],
  ])('states how %s receives the prompt', (base, line) => {
    mockBridge([]);
    mountWith(<AgentBuilder {...props({ profile: profileFixture({ id: 'profile-a', baseAgentId: base }) })} />, hostWith());
    go('prompt');
    expect(screen.getByTestId('delivery-line').textContent).toBe(line);
    expect((screen.getByTestId('builder-prompt') as HTMLTextAreaElement).disabled).toBe(false);
  });

  it('warns that aider cannot be restricted, and notes strict mode for claude', () => {
    mockBridge([]);
    const view = mountWith(<AgentBuilder {...props({ profile: profileFixture({ id: 'profile-a', baseAgentId: 'aider', mcpTools: [] }) })} />, hostWith());
    go('tools');
    expect(screen.getByText("Aider can't be restricted to these tools yet; the list is saved for when it can.")).toBeTruthy();
    go('limits');
    expect(screen.getByText('Not enforced for Aider')).toBeTruthy();
    view.unmount();
    mountWith(<AgentBuilder {...props({ profile: profileFixture({ id: 'profile-a', baseAgentId: 'claude', mcpTools: [] }) })} />, hostWith());
    go('tools');
    expect(screen.getByText(/see only these midnite tools, and no other MCP servers/)).toBeTruthy();
    go('limits');
    expect(screen.queryByText('Not enforced for Claude')).toBeNull();
  });

  it('counts the prompt and turns the counter destructive past 95%', () => {
    mockBridge([]);
    mountWith(<AgentBuilder {...props()} />, hostWith());
    go('prompt');
    expect(screen.getByTestId('prompt-counter').textContent).toBe('0 / 20,000');
    expect(screen.getByTestId('prompt-counter').className).not.toContain('text-destructive');
    type(screen.getByTestId('builder-prompt'), 'x'.repeat(19_001));
    expect(screen.getByTestId('prompt-counter').textContent).toBe('19,001 / 20,000');
    expect(screen.getByTestId('prompt-counter').className).toContain('text-destructive');
  });

  it('lists skills with scope badges, keeps a vanished one ticked as "not found", and states loading and errors', () => {
    mockBridge([]);
    const useSkills = (): ReturnType<AgentProfilesHost['useSkills']> => ({
      skills: [{ name: 'review', description: 'Reviews a diff', scope: 'user' }],
      loading: false,
      error: null,
    });
    const view = mountWith(<AgentBuilder {...props({ profile: profileFixture({ id: 'profile-a', skills: ['review', 'gone'] }) })} />, hostWith({ useSkills }));
    go('skills');
    const skills = screen.getByRole('group', { name: 'Skills' });
    expect(within(skills).getByText('user')).toBeTruthy();
    expect(within(skills).getByText('not found')).toBeTruthy();
    expect((within(skills).getByRole('checkbox', { name: /gone/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText('Skills are suggested in the prompt, not enforced.')).toBeTruthy();
    view.unmount();
    mountWith(<AgentBuilder {...props()} />, hostWith({ useSkills: () => ({ skills: [], loading: true, error: null }) }));
    go('skills');
    expect(screen.getByText('Loading skills…')).toBeTruthy();
    cleanup();
    mountWith(<AgentBuilder {...props()} />, hostWith({ useSkills: () => ({ skills: [], loading: false, error: 'boom' }) }));
    go('skills');
    expect(screen.getByText("Couldn't list skills: boom")).toBeTruthy();
    cleanup();
    mountWith(<AgentBuilder {...props()} />, hostWith());
    go('skills');
    expect(screen.getByText('No skills found for Claude.')).toBeTruthy();
  });

  it('edits limits: empty is unset, No cap is null', async () => {
    const bridge = mockBridge([]);
    mountWith(<AgentBuilder {...props()} />, hostWith());
    go('limits');
    const tool = screen.getByLabelText('Tool calls per minute') as HTMLInputElement;
    expect(tool.placeholder).toBe('120');
    type(tool, '7');
    fireEvent.click(screen.getByRole('checkbox', { name: 'No cap' }));
    fireEvent.click(saveButton());
    await waitFor(() => expect(bridge.save).toHaveBeenCalled());
    expect(bridge.save.mock.calls[0]![0].profile.limits).toEqual({ toolCallsPerMinute: 7, spendTokensPerSession: null });
  });

  it('rejects a limit below 1', () => {
    const bridge = mockBridge([]);
    mountWith(<AgentBuilder {...props()} />, hostWith());
    go('limits');
    type(screen.getByLabelText('Tool calls per minute'), '0');
    fireEvent.click(saveButton());
    expect(bridge.save).not.toHaveBeenCalled();
    expect(screen.getByText('Enter a whole number of 1 or more.')).toBeTruthy();
  });

  it('reports the draft as unsaved by name and clears it on Discard', () => {
    mockBridge([]);
    const onDirtyChange = vi.fn();
    mountWith(<AgentBuilder {...props({ onDirtyChange })} />, hostWith());
    expect(onDirtyChange).toHaveBeenLastCalledWith(null);
    type(name(), 'Beta');
    expect(onDirtyChange).toHaveBeenLastCalledWith('Beta');
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(name().value).toBe('Alpha');
    expect(onDirtyChange).toHaveBeenLastCalledWith(null);
  });

  it('treats a cleared icon as unchanged', () => {
    mockBridge([]);
    const onDirtyChange = vi.fn();
    mountWith(<AgentBuilder {...props({ onDirtyChange })} />, hostWith());
    const icon = screen.getByLabelText('Icon') as HTMLSelectElement;
    fireEvent.change(icon, { target: { value: 'claude' } });
    expect(onDirtyChange).toHaveBeenLastCalledWith('Alpha');
    fireEvent.change(icon, { target: { value: '' } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(null);
  });

  it('Discard on an unsaved new agent returns to the list', () => {
    mockBridge([]);
    const onDone = vi.fn();
    mountWith(<AgentBuilder {...props({ isNew: true, onDone })} />, hostWith());
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onDone).toHaveBeenCalled();
  });

  it('shows "Saving…" while the save is pending, and does not report a save left behind', async () => {
    const bridge = mockBridge([]);
    const onSaved = vi.fn();
    let release!: () => void;
    bridge.save.mockImplementationOnce(
      ({ profile }: { profile: ReturnType<typeof profileFixture> }) =>
        new Promise((resolve) => {
          release = () => resolve({ ok: true, value: { status: 'saved', profile } } as never);
        }),
    );
    const { unmount } = mountWith(<AgentBuilder {...props({ onSaved })} />, hostWith());
    type(name(), 'Beta');
    fireEvent.click(saveButton());
    await screen.findByText('Saving…');
    expect(saveButton().disabled).toBe(true);
    unmount();
    await act(async () => release());
    await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('uses the host pop-up, saying live sessions keep their old settings', async () => {
    mockBridge([]);
    const showToast = vi.fn();
    mountWith(<AgentBuilder {...props()} />, hostWith({ showToast, useLiveSessionCount: () => 2 }));
    type(name(), 'Beta');
    fireEvent.click(saveButton());
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));
    expect(showToast.mock.calls[0]![0].message).toMatch(/^Saved Beta\. Running sessions keep their model, prompt and tools until relaunched/);
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('gives every field an info popover', () => {
    mockBridge([]);
    mountWith(<AgentBuilder {...props({ profile: profileFixture({ id: 'profile-a', mcpTools: [] }) })} />, hostWith());
    let total = 0;
    for (const step of ['identity', 'base', 'prompt', 'tools', 'skills', 'limits', 'blueprint']) {
      go(step);
      const labels = Array.from(document.querySelectorAll('label[for]')).filter((l) => l.parentElement?.className.includes('items-center gap-1'));
      total += labels.length;
      for (const label of labels) {
        const text = label.textContent!;
        expect(within(label.parentElement as HTMLElement).getByRole('button', { name: `About ${text}` }), text).toBeTruthy();
      }
    }
    expect(total).toBeGreaterThanOrEqual(15);
  });

  describe('wizard', () => {
    const page = (id: string): HTMLElement | null => screen.queryByTestId(`builder-page-${id}`);
    const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name }) as HTMLButtonElement;
    const dot = (id: string): HTMLElement => screen.getByTestId(`builder-dot-${id}`);

    it('shows one page at a time, with named steps and a dot per page', () => {
      mockBridge([]);
      mountWith(<AgentBuilder {...props({ profile: profileFixture({ id: 'profile-a', skills: ['a', 'b'] }) })} />, hostWith());
      const nav = screen.getByRole('navigation', { name: 'Builder steps' });
      expect(within(nav).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
        'Identity, complete',
        'Base, complete',
        'Prompt, complete',
        'Tools, complete',
        'Skills, complete, 2 chosen',
        'Limits, complete',
        'Blueprint, complete',
      ]);
      expect(within(screen.getByRole('group', { name: 'Builder pages' })).getAllByRole('button')).toHaveLength(7);
      expect(page('identity')).toBeTruthy();
      expect(document.querySelectorAll('[data-testid^="builder-page-"]')).toHaveLength(1);
      expect(button('Back').disabled).toBe(true);
    });

    it('pages with Next, Back, steps and dots, and focuses the new page', () => {
      mockBridge([]);
      mountWith(<AgentBuilder {...props()} />, hostWith());
      fireEvent.click(button('Next'));
      expect(page('base')).toBeTruthy();
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Base' }));
      expect(dot('base').getAttribute('aria-current')).toBe('step');
      fireEvent.click(button('Back'));
      expect(page('identity')).toBeTruthy();
      fireEvent.click(dot('blueprint'));
      expect(page('blueprint')).toBeTruthy();
      expect(button('Next').disabled).toBe(true);
      go('limits');
      expect(page('limits')).toBeTruthy();
    });

    it('keeps the draft across pages and saves from any of them', async () => {
      const bridge = mockBridge([]);
      mountWith(<AgentBuilder {...props()} />, hostWith());
      type(name(), 'Beta');
      go('prompt');
      type(screen.getByTestId('builder-prompt'), 'hello');
      go('identity');
      expect(name().value).toBe('Beta');
      go('limits');
      fireEvent.click(saveButton());
      await waitFor(() => expect(bridge.save).toHaveBeenCalled());
      expect(bridge.save.mock.calls[0]![0].profile).toMatchObject({ name: 'Beta', systemPrompt: 'hello' });
    });

    it('takes a refused Save to the first step with an error and marks every bad step', () => {
      const bridge = mockBridge([]);
      mountWith(<AgentBuilder {...props()} />, hostWith());
      type(name(), ' ');
      go('limits');
      type(screen.getByLabelText('Tool calls per minute'), '0');
      go('blueprint');
      fireEvent.click(saveButton());
      expect(bridge.save).not.toHaveBeenCalled();
      expect(page('identity')).toBeTruthy();
      expect(document.activeElement).toBe(name());
      expect(screen.getByTestId('builder-step-identity').getAttribute('data-state')).toBe('error');
      expect(screen.getByTestId('builder-step-limits').getAttribute('data-state')).toBe('error');
      expect(screen.getByTestId('builder-step-base').getAttribute('data-state')).toBe('complete');
    });

    it('does not mark steps of a new agent complete or wrong before they are visited', () => {
      mockBridge([]);
      mountWith(<AgentBuilder {...props({ isNew: true, profile: { ...profileFixture({ id: 'profile-a' }), name: '' } })} />, hostWith());
      expect(screen.getByTestId('builder-step-base').getAttribute('data-state')).toBe('todo');
      expect(screen.getByTestId('builder-step-identity').getAttribute('data-state')).toBe('todo');
      go('base');
      expect(screen.getByTestId('builder-step-identity').getAttribute('data-state')).toBe('error');
    });

    it('does not save when the page form is submitted by Enter', () => {
      const bridge = mockBridge([]);
      mountWith(<AgentBuilder {...props({ isNew: true })} />, hostWith());
      go('tools');
      fireEvent.submit(document.querySelector('form')!);
      expect(bridge.save).not.toHaveBeenCalled();
    });

    it('slides the new page in by direction, and not at all under reduced motion', () => {
      mockBridge([]);
      const animate = vi.fn();
      Element.prototype.animate = animate as unknown as Element['animate'];
      mountWith(<AgentBuilder {...props()} />, hostWith());
      expect(animate).not.toHaveBeenCalled();
      go('prompt');
      expect(animate.mock.calls[0]![0][0].transform).toBe('translateX(24px)');
      animate.mockClear();
      go('base');
      expect(animate.mock.calls[0]![0][0].transform).toBe('translateX(-24px)');
      animate.mockClear();
      window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
      go('tools');
      expect(animate).not.toHaveBeenCalled();
      delete (Element.prototype as { animate?: unknown }).animate;
    });
  });

  it('sets --builder-footer-h from the measured footer height', () => {
    mockBridge([]);
    let callback!: ResizeObserverCallback;
    class FakeResize {
      constructor(cb: ResizeObserverCallback) {
        callback = cb;
      }
      observe = vi.fn();
      disconnect = vi.fn();
    }
    vi.stubGlobal('ResizeObserver', FakeResize);
    mountWith(<AgentBuilder {...props()} />, hostWith());
    act(() => callback([{ contentRect: { height: 61 } } as ResizeObserverEntry], {} as ResizeObserver));
    expect(screen.getByTestId('agents-builder').style.getPropertyValue('--builder-footer-h')).toBe('61px');
    vi.unstubAllGlobals();
  });
});
