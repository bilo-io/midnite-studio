import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CouncilsView, useCouncilsHistoryStore } from '@midnite/studio-feature-councils/renderer/testing';
import type { Council, CouncilRun } from '@midnite/studio-shared';

import { DialogHost } from '../../components/dialog-host';
import { useUiStore } from '../../store/ui-store';
import { StudioProviders } from '../studio-providers';

// vitest-twin for the councils.spec.ts navigation tests: the panel-stack
// (list → council → run), Back/Forward retracing it, a run picked from the
// rail, and the stack surviving an unmount (it lives in a module-level store).
// The real-layout / computed-CSS reduced-motion tests stay in Playwright.

const STARTERS = [
  { id: 'm1', name: 'Optimist', provider: 'claude', role: 'r' },
  { id: 'm2', name: 'Skeptic', provider: 'codex', role: 'r' },
  { id: 'm3', name: 'Pragmatist', provider: 'claude', role: 'r' },
];

/** A stateful stand-in for main: create, list and instantly-completed runs, like the mock bridge's. */
function stubBridge() {
  let councils: Council[] = [];
  let runs: CouncilRun[] = [];
  const council = {
    list: vi.fn(async () => ({ councils })),
    get: vi.fn(async (req: { id: string }) => ({ council: councils.find((c) => c.id === req.id) ?? null })),
    create: vi.fn(async (req: { name: string }) => {
      const created = {
        id: `c${councils.length + 1}`,
        name: req.name,
        members: STARTERS,
        synthProvider: 'claude',
        synthesisType: 'brainstorm',
        createdAt: 1,
        updatedAt: 1,
      } as unknown as Council;
      councils = [...councils, created];
      return { ok: true as const, value: created };
    }),
    updateMembers: vi.fn(async () => ({ ok: true as const })),
    run: {
      list: vi.fn(async (req: { councilId: string }) => ({ runs: runs.filter((r) => r.councilId === req.councilId) })),
      get: vi.fn(async (req: { runId: string }) => ({ run: runs.find((r) => r.id === req.runId) ?? null })),
      start: vi.fn(async (req: { councilId: string; prompt: string }) => {
        const c = councils.find((x) => x.id === req.councilId)!;
        const run = {
          id: `run-${runs.length + 1}`,
          councilId: req.councilId,
          prompt: req.prompt,
          format: 'brainstorm',
          status: 'completed',
          synthProvider: c.synthProvider,
          members: c.members.map((m) => ({
            memberId: m.id,
            name: m.name,
            provider: m.provider,
            role: m.role,
            status: 'succeeded',
            output: `${m.name}'s answer to: ${req.prompt}`,
            truncated: false,
            startedAt: 1,
            endedAt: 1,
          })),
          synthesisStatus: 'succeeded',
          synthesisOutput: `Synthesis of the panel's views on: ${req.prompt}`,
          synthesisTruncated: false,
          turns: [],
          turnStartedAt: 1,
          createdAt: 1,
          updatedAt: 1,
        } as unknown as CouncilRun;
        runs = [...runs, run];
        return { ok: true as const, value: run };
      }),
    },
  };
  vi.stubGlobal('window', Object.assign(window, { midniteStudio: { council, security: { scanContent: vi.fn(async () => ({ score: 0, threshold: 0.5, flagged: false, signals: [] })) } } }));
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DialogHost>
        <StudioProviders>
          <div role="main">
            <CouncilsView />
          </div>
        </StudioProviders>
      </DialogHost>
    </QueryClientProvider>,
  );
}

async function createCouncil(name: string) {
  fireEvent.click(await screen.findByRole('button', { name: 'New council' }));
  const dialog = await screen.findByRole('dialog', { name: 'New council' });
  fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: name } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
  await screen.findByRole('heading', { name });
}

async function ask(prompt: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Council prompt' }), { target: { value: prompt } });
  fireEvent.click(screen.getAllByTestId('council-composer-send').find((el) => !el.closest('[aria-hidden]'))!);
  await screen.findByRole('tab', { name: /^Optimist/ });
}

/** Both panes stay mounted for the slide; wait for the outgoing one to go. */
const settled = () => waitFor(() => expect(document.querySelector('.panel-stack-pane[aria-hidden]')).toBeNull());

const back = () => within(screen.getByRole('main')).getByRole('button', { name: 'Back' });
const forward = () => within(screen.getByRole('main')).getByRole('button', { name: 'Forward' });

// The stack is a module-level store, so each test starts from a fresh one.
beforeEach(() => useCouncilsHistoryStore.getState().reset());

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Councils navigation (Phase 42 Themes D and E)', () => {
  it('creating a council seeds its starter members and lands on the council entry', async () => {
    stubBridge();
    useUiStore.setState({ councilConfigCollapsed: false });
    mount();
    await createCouncil('Architecture review');
    const names = screen.getAllByRole('textbox', { name: 'Member name', hidden: true }).map((el) => (el as HTMLInputElement).value);
    expect(names).toEqual(['Optimist', 'Skeptic', 'Pragmatist']);
  });

  it('running a consultation renders member tabs and a synthesis', async () => {
    stubBridge();
    useUiStore.setState({ councilConfigCollapsed: false });
    mount();
    await createCouncil('Ship it?');
    await ask('Should we ship the new onboarding flow?');
    fireEvent.click(screen.getByRole('tab', { name: 'Synthesis' }));
    expect(await screen.findByText(/Synthesis of the panel's views on/)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /^Optimist/ }));
    expect(await screen.findByText(/Optimist's answer to/)).toBeTruthy();
  });

  it('list → council → run, and back/forward retrace it', async () => {
    stubBridge();
    useUiStore.setState({ councilConfigCollapsed: false });
    mount();
    await createCouncil('Retro');
    expect((back() as HTMLButtonElement).disabled).toBe(false);
    expect((forward() as HTMLButtonElement).disabled).toBe(true);

    await ask('Ship it?');
    fireEvent.click(back());
    await waitFor(() => expect(screen.queryByRole('tab', { name: /^Optimist/ })).toBeNull());
    expect(screen.getByTestId('council-synthesizer')).toBeTruthy();
    await settled();
    fireEvent.click(back());
    await screen.findByText('Select a council');
    expect((back() as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(forward());
    fireEvent.click(forward());
    await screen.findByRole('tab', { name: /^Optimist/ });
    expect((forward() as HTMLButtonElement).disabled).toBe(true);
  });

  it('a run picked from the rail navigates the centre pane', async () => {
    stubBridge();
    useUiStore.setState({ councilConfigCollapsed: false });
    mount();
    await createCouncil('Roadmap');
    await ask('First question');

    fireEvent.click(screen.getByRole('button', { name: 'Back to councils' }));
    await screen.findByRole('button', { name: 'New council' });
    expect(screen.getByText('Select a council')).toBeTruthy();

    fireEvent.click(await screen.findByRole('button', { name: 'Roadmap 3 members' }));
    fireEvent.click(await screen.findByRole('button', { name: /First question/ }));
    await screen.findByRole('tab', { name: /^Optimist/ });
  });

  it('the navigation stack survives unmounting Councils and coming back', async () => {
    stubBridge();
    useUiStore.setState({ councilConfigCollapsed: false });
    const first = mount();
    await createCouncil('Survives');
    first.unmount();
    mount();
    await screen.findByRole('heading', { name: 'Survives' });
    expect((back() as HTMLButtonElement).disabled).toBe(false);
  });
});
