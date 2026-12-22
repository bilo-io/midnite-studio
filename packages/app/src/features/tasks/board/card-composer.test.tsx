import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ForgeIssueRef, ForgeProjectItem, TerminalSession } from '@midnite/studio-shared';
import { EMPTY_ISSUE_LINK_SET } from '@midnite/studio-shared';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CardComposer } from './card-composer';
import { DialogHost } from '../../../components/dialog-host';
import { useUiStore } from '../../../store/ui-store';
import { useToastStore } from '../../../store/toast-store';
import { useTerminalStore } from '../../terminal/terminal-store';

const openLinkFromEvent = vi.fn();
vi.mock('../../../services/open-in-midnite', () => ({
  openLinkFromEvent: (...args: unknown[]) => openLinkFromEvent(...args),
}));

afterEach(cleanup);

const agentList = vi.fn(async () => ({
  agents: [
    { id: 'claude', label: 'Claude', command: 'claude', args: [], accent: '#000' },
    { id: 'codex', label: 'Codex', command: 'codex', args: [], accent: '#111' },
  ],
  status: [],
}));

vi.mock('@midnite/studio-frame', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@midnite/studio-frame')>()),
  bridge: () => ({
    terminal: { list: vi.fn(async () => ({ sessions: [] })), save: vi.fn() },
    agent: { list: agentList },
  }),
  hasBridge: () => true,
}));

const item: ForgeProjectItem = {
  id: 'item1',
  content: {
    type: 'issue',
    id: 'I_1',
    number: 42,
    repo: '',
    title: 'Fix the flaky test',
    url: 'https://github.com/acme/widgets/issues/42',
    state: 'open',
    assignees: ['octocat'],
    body: 'Steps to reproduce…',
    labels: ['bug'],
    dependencies: EMPTY_ISSUE_LINK_SET,
    linkedPrs: [],
  },
  fieldValues: {},
};

function renderComposer(blockers?: readonly ForgeIssueRef[]) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Launch and run's confirm (Theme B) reaches `useDialogs()` unconditionally
  // — every render needs the host it expects in the real app tree, same as
  // `board-view.test.tsx`'s own `renderWithClient`.
  return render(
    <QueryClientProvider client={queryClient}>
      <DialogHost>
        <CardComposer projectId="PVT_1" repoId="repo-1" worktreePath="/repo/widgets" item={item} blockers={blockers} />
      </DialogHost>
    </QueryClientProvider>,
  );
}

const liveSession = (): TerminalSession => ({
  id: 's1',
  kind: 'agent',
  agentId: 'claude',
  title: 'card',
  cwd: '/repo/widgets',
  repoId: 'repo-1',
  createdAt: 1,
  surface: 'kanban',
  taskRef: { projectId: 'PVT_1', itemId: 'item1' },
});

describe('CardComposer', () => {
  beforeEach(() => {
    openLinkFromEvent.mockReset();
    useTerminalStore.setState({
      sessions: [],
      activeId: null,
      states: {},
      pendingInput: {},
    });
    useUiStore.setState({ terminalOpen: false, terminalListOpen: false, launchAndRunEnabled: false });
    useToastStore.setState({ toasts: [] });
  });

  it('seeds the prompt from the card as the issue link for GitHub issues and shows the composed command above Start', () => {
    renderComposer();

    const descriptionView = screen.getByTestId('card-description-view');
    expect(descriptionView.textContent).toBe('https://github.com/acme/widgets/issues/42');
    expect(descriptionView.textContent).not.toContain('Steps to reproduce…');

    fireEvent.click(screen.getByRole('button', { name: 'Edit description' }));
    const textarea = screen.getByLabelText('Prompt') as HTMLTextAreaElement;
    expect(textarea.value).toBe('https://github.com/acme/widgets/issues/42');

    // Theme B (Phase 50) wraps Start alongside a conditional "Launch and
    // run" button in its own row div, so the composed-command preview is no
    // longer inside `card-start`'s nearest ancestor `div` — asserted on its
    // own stable test id instead of a DOM-distance-dependent traversal.
    expect(screen.getByTestId('card-command-preview').textContent).toContain('claude');
  });

  it('Start opens a kanban session bound to the card via taskRef, prompt queued but not sent', () => {
    renderComposer();

    fireEvent.click(screen.getByTestId('card-start'));

    const sessions = useTerminalStore.getState().sessions;
    expect(sessions).toHaveLength(1);
    const created = sessions[0]!;
    expect(created.surface).toBe('kanban');
    expect(created.taskRef).toEqual({ projectId: 'PVT_1', itemId: 'item1' });
    expect(created.repoId).toBe('repo-1');
    expect(created.cwd).toBe('/repo/widgets');

    const queued = useTerminalStore.getState().pendingInput[created.id];
    expect(queued).toContain('https://github.com/acme/widgets/issues/42');
    expect(queued?.endsWith('\r')).toBe(false); // autoSend: false — typed, not sent
  });

  it('editing the prompt before Start changes what gets queued', () => {
    renderComposer();

    fireEvent.click(screen.getByTestId('card-description-view'));
    const textarea = screen.getByLabelText('Prompt');
    fireEvent.change(textarea, { target: { value: 'A hand-edited prompt' } });
    fireEvent.blur(textarea);
    expect(screen.getByTestId('card-description-view').textContent).toBe('A hand-edited prompt');
    fireEvent.click(screen.getByTestId('card-start'));

    const created = useTerminalStore.getState().sessions[0]!;
    expect(useTerminalStore.getState().pendingInput[created.id]).toContain('A hand-edited prompt');
  });

  describe('Description links and editing', () => {
    it('renders the seeded issue URL as a clickable link that opens via openLinkFromEvent without entering edit mode', () => {
      renderComposer();

      const link = screen.getByRole('link', { name: 'https://github.com/acme/widgets/issues/42' });
      expect(link.getAttribute('href')).toBe('https://github.com/acme/widgets/issues/42');

      fireEvent.click(link);
      expect(openLinkFromEvent).toHaveBeenCalledTimes(1);
      expect(openLinkFromEvent).toHaveBeenCalledWith(
        'https://github.com/acme/widgets/issues/42',
        expect.anything(),
        { preferInAppRoute: true },
      );
      expect(screen.queryByLabelText('Prompt')).toBeNull();
    });

    it('linkifies http and https URLs and leaves unsafe schemes like javascript: as plain text', () => {
      renderComposer();

      fireEvent.click(screen.getByRole('button', { name: 'Edit description' }));
      const textarea = screen.getByLabelText('Prompt');
      fireEvent.change(textarea, {
        target: {
          value: 'See http://example.com/a and https://example.org/docs. Ignore javascript:alert(1)',
        },
      });
      fireEvent.keyDown(textarea, { key: 'Escape' });

      expect(screen.getByRole('link', { name: 'http://example.com/a' }).getAttribute('href')).toBe(
        'http://example.com/a',
      );
      expect(screen.getByRole('link', { name: 'https://example.org/docs' }).getAttribute('href')).toBe(
        'https://example.org/docs',
      );
      expect(screen.getByTestId('card-description-view').textContent).toContain('javascript:alert(1)');
      expect(screen.queryByRole('link', { name: /javascript:/ })).toBeNull();
    });

    it('exits edit mode when clicking Done', () => {
      renderComposer();

      fireEvent.click(screen.getByRole('button', { name: 'Edit description' }));
      const textarea = screen.getByLabelText('Prompt');
      fireEvent.change(textarea, { target: { value: 'Updated text' } });
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));

      expect(screen.queryByLabelText('Prompt')).toBeNull();
      expect(screen.getByTestId('card-description-view').textContent).toBe('Updated text');
    });
  });

  describe('Start button rainbow styling', () => {
    it('wears the rainbow gradient border and hover glow when enabled', () => {
      renderComposer();

      const start = screen.getByTestId('card-start');
      expect(start.className).toContain('gradient-border');
      expect(start.className).toContain('gradient-border--always');
      expect(start.className).toContain('gradient-border--hover');
      expect(start.className).toContain('hover:shadow-[');
    });

    it('drops the rainbow gradient border and hover glow when disabled', () => {
      renderComposer([{ repo: '', number: 199 }]);

      const start = screen.getByTestId('card-start');
      expect(start).toHaveProperty('disabled', true);
      expect(start.className).not.toContain('gradient-border');
      expect(start.className).not.toContain('hover:shadow-[');
      expect(start.className).toContain('border-border');
    });
  });

  it('a live session (found via findCardSession) hides the form and shows Stop instead of a second Start', () => {
    useTerminalStore.setState({
      sessions: [liveSession()],
      activeId: null,
      states: { s1: 'open' },
      pendingInput: {},
    });

    renderComposer();

    expect(screen.getByText('Running')).toBeDefined();
    expect(screen.queryByTestId('card-start')).toBeNull();
    expect(screen.getByTestId('card-stop')).toBeDefined();
  });

  it('Stop puts the session to sleep — the session stays bound, so the form does not come back on its own (Phase 50 Theme A)', () => {
    useTerminalStore.setState({
      sessions: [liveSession()],
      activeId: null,
      states: { s1: 'open' },
      pendingInput: {},
    });

    renderComposer();
    fireEvent.click(screen.getByTestId('card-stop'));

    const slept = useTerminalStore.getState().sessions.find((s) => s.id === 's1');
    expect(slept?.asleep).toBe(true);
    expect(screen.queryByTestId('card-start')).toBeNull();
    expect(screen.getByTestId('card-dismiss')).toBeDefined();
  });

  describe('the concurrent-session soft warning (Phase 50 Theme A)', () => {
    const otherLiveSession = (n: number): TerminalSession => ({
      id: `other-${n}`,
      kind: 'agent',
      agentId: 'claude',
      title: 'card',
      cwd: '/repo/widgets',
      repoId: 'repo-1',
      createdAt: 1,
      surface: 'kanban',
      taskRef: { projectId: 'PVT_1', itemId: `other-item-${n}` },
    });

    it('warns, but still launches, once this would be the 6th concurrently-live card session', () => {
      const others = [1, 2, 3, 4, 5].map(otherLiveSession);
      useTerminalStore.setState({
        sessions: others,
        activeId: null,
        states: Object.fromEntries(others.map((s) => [s.id, 'open'])),
        pendingInput: {},
      });

      renderComposer();
      fireEvent.click(screen.getByTestId('card-start'));

      expect(useToastStore.getState().toasts).toHaveLength(1);
      expect(useToastStore.getState().toasts[0]).toMatchObject({ status: 'warning' });
      // Soft — never a block: the launch still happens.
      expect(useTerminalStore.getState().sessions).toHaveLength(6);
    });

    it('no warning below the threshold', () => {
      const others = [1, 2, 3, 4].map(otherLiveSession);
      useTerminalStore.setState({
        sessions: others,
        activeId: null,
        states: Object.fromEntries(others.map((s) => [s.id, 'open'])),
        pendingInput: {},
      });

      renderComposer();
      fireEvent.click(screen.getByTestId('card-start'));

      expect(useToastStore.getState().toasts).toHaveLength(0);
    });
  });

  describe('Dismiss (Phase 50 Theme A)', () => {
    it('is absent for a still-live session — Stop is the control there, not Dismiss', () => {
      useTerminalStore.setState({
        sessions: [liveSession()],
        activeId: null,
        states: { s1: 'open' },
        pendingInput: {},
      });

      renderComposer();

      expect(screen.queryByTestId('card-dismiss')).toBeNull();
    });

    it('clears the binding and brings the Start form back', () => {
      useTerminalStore.setState({
        sessions: [liveSession()],
        activeId: null,
        states: { s1: 'exited' },
        pendingInput: {},
      });

      renderComposer();
      expect(screen.queryByTestId('card-start')).toBeNull();

      fireEvent.click(screen.getByTestId('card-dismiss'));

      const dismissed = useTerminalStore.getState().sessions.find((s) => s.id === 's1');
      expect(dismissed?.surface).toBeUndefined();
      expect(dismissed?.taskRef).toBeUndefined();
      expect(screen.getByTestId('card-start')).toBeDefined();
    });

    it('a fresh Start after Dismiss is the session findAnyCardSession resolves — not the old one', () => {
      useTerminalStore.setState({
        sessions: [liveSession()],
        activeId: null,
        states: { s1: 'exited' },
        pendingInput: {},
      });

      renderComposer();
      fireEvent.click(screen.getByTestId('card-dismiss'));
      fireEvent.click(screen.getByTestId('card-start'));

      const bound = useTerminalStore
        .getState()
        .sessions.filter((s) => s.surface === 'kanban' && s.taskRef?.itemId === 'item1');
      expect(bound).toHaveLength(1);
      expect(bound[0]?.id).not.toBe('s1');
    });
  });

  it('picking a model for Claude adds a --model flag to the queued command', () => {
    renderComposer();

    const modelInput = screen.getByLabelText('Model');
    fireEvent.mouseDown(modelInput);
    fireEvent.click(screen.getByText('Opus 5'));

    fireEvent.click(screen.getByTestId('card-start'));

    const created = useTerminalStore.getState().sessions[0]!;
    expect(useTerminalStore.getState().pendingInput[created.id]).toContain('--model claude-opus-5');
  });

  it('switching to an agent with no model flag disables Model and drops back to Default', () => {
    renderComposer();

    const agentInput = screen.getByLabelText('Agent');
    fireEvent.mouseDown(agentInput);
    fireEvent.click(screen.getByText('Codex'));

    const modelInput = screen.getByLabelText('Model') as HTMLInputElement;
    expect(modelInput.disabled).toBe(true);
    expect(screen.getByText('Default')).toBeDefined();

    fireEvent.click(screen.getByTestId('card-start'));
    const created = useTerminalStore.getState().sessions[0]!;
    expect(useTerminalStore.getState().pendingInput[created.id]).not.toContain('--model');
  });

  describe('the Terminal button', () => {
    it('is absent until this card has a session', () => {
      renderComposer();
      expect(screen.queryByTestId('composer-reveal-terminal')).toBeNull();
    });

    it('reveals a live session in the terminal panel', () => {
      useTerminalStore.setState({
        sessions: [liveSession()],
        states: { s1: 'open' },
        activeId: null,
        pendingInput: {},
      });

      renderComposer();
      fireEvent.click(screen.getByTestId('composer-reveal-terminal'));

      expect(useUiStore.getState().terminalOpen).toBe(true);
      expect(useTerminalStore.getState().activeId).toBe('s1');
    });

    it('is offered for an ENDED session too — the scrollback is the answer to "what did it do"', () => {
      useTerminalStore.setState({
        sessions: [liveSession()],
        states: { s1: 'exited' },
        activeId: null,
        pendingInput: {},
      });

      renderComposer();
      expect(screen.getByText('Ended')).toBeDefined();
      expect(screen.queryByTestId('card-stop')).toBeNull();
      expect(screen.getByTestId('card-dismiss')).toBeDefined();
      fireEvent.click(screen.getByTestId('composer-reveal-terminal'));

      expect(useTerminalStore.getState().activeId).toBe('s1');
    });
  });

  describe('Launch and run (Phase 50 Theme B)', () => {
    it('is not rendered at all with the setting off — the default', () => {
      renderComposer();

      expect(screen.getByTestId('card-start')).toBeDefined();
      expect(screen.queryByTestId('card-launch-and-run')).toBeNull();
    });

    it('appears beside Start once the setting is on', () => {
      useUiStore.setState({ launchAndRunEnabled: true });
      renderComposer();

      expect(screen.getByTestId('card-launch-and-run')).toBeDefined();
    });

    it('opens a confirm showing the exact command and sends nothing before it is accepted', () => {
      useUiStore.setState({ launchAndRunEnabled: true });
      renderComposer();

      const preview = screen.getByTestId('card-command-preview').textContent!;
      fireEvent.click(screen.getByTestId('card-launch-and-run'));

      // The dialog body is the command preview verbatim: what gets confirmed
      // is what gets run, which is the whole reason this path is confirmed
      // every time rather than only the first. Queried inside the dialog,
      // since the composer's own preview line carries the same text.
      const dialog = within(screen.getByRole('dialog'));
      expect(dialog.getByText('Launch and run?')).toBeDefined();
      expect(dialog.getByText(preview)).toBeDefined();
      // Nothing launched yet — the confirm is a gate, not a receipt.
      expect(useTerminalStore.getState().sessions).toHaveLength(0);
    });

    it('cancelling the confirm launches nothing', () => {
      useUiStore.setState({ launchAndRunEnabled: true });
      renderComposer();

      fireEvent.click(screen.getByTestId('card-launch-and-run'));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

      expect(useTerminalStore.getState().sessions).toHaveLength(0);
    });

    it('confirming queues the prompt WITH the send — the one difference from Start', () => {
      useUiStore.setState({ launchAndRunEnabled: true });
      renderComposer();

      fireEvent.click(screen.getByTestId('card-launch-and-run'));
      // Scoped to the dialog: the trigger button carries the same label.
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', { name: 'Launch and run' }),
      );

      const sessions = useTerminalStore.getState().sessions;
      expect(sessions).toHaveLength(1);
      const created = sessions[0]!;
      // Same binding as Start's: only `autoSend` differs, because both paths
      // funnel through the one `launch()`.
      expect(created.surface).toBe('kanban');
      expect(created.taskRef).toEqual({ projectId: 'PVT_1', itemId: 'item1' });

      const queued = useTerminalStore.getState().pendingInput[created.id];
      expect(queued).toContain('https://github.com/acme/widgets/issues/42');
      expect(queued?.endsWith('\r')).toBe(true); // autoSend: true — sent, not just typed
    });
  });

  describe('tabs (Task and Agent)', () => {
    it('defaults to Task tab and allows switching between Task and Agent tabs', () => {
      renderComposer();

      const taskTab = screen.getByRole('tab', { name: /Task/ });
      const agentTab = screen.getByRole('tab', { name: /Agent/ });

      expect(taskTab.getAttribute('aria-selected')).toBe('true');
      expect(agentTab.getAttribute('aria-selected')).toBe('false');

      // Start button is visible on Task tab
      expect(screen.getByTestId('card-start')).toBeDefined();

      // Switch to Agent tab
      fireEvent.click(agentTab);
      expect(taskTab.getAttribute('aria-selected')).toBe('false');
      expect(agentTab.getAttribute('aria-selected')).toBe('true');

      // Start button is still visible on Agent tab
      expect(screen.getByTestId('card-start')).toBeDefined();
    });

    it('shows Launch and run button on both tabs when enabled', () => {
      useUiStore.setState({ launchAndRunEnabled: true });
      renderComposer();

      const taskTab = screen.getByRole('tab', { name: /Task/ });
      const agentTab = screen.getByRole('tab', { name: /Agent/ });

      // On Task tab
      expect(screen.getByTestId('card-launch-and-run')).toBeDefined();

      // On Agent tab
      fireEvent.click(agentTab);
      expect(screen.getByTestId('card-launch-and-run')).toBeDefined();

      // Back to Task tab
      fireEvent.click(taskTab);
      expect(screen.getByTestId('card-launch-and-run')).toBeDefined();
    });
  });

  describe('blockers (Phase 75 Theme G)', () => {
    it('with no blockers prop at all (board mode), Start is enabled — the default call site is unaffected', () => {
      renderComposer(undefined);
      expect(screen.getByTestId('card-start')).toHaveProperty('disabled', false);
      expect(screen.getByTestId('card-start').getAttribute('title')).toBeNull();
    });

    it('an api/field-sourced blocker disables Start, with a title naming both blockers', () => {
      renderComposer([
        { repo: '', number: 199 },
        { repo: '', number: 204 },
      ]);

      const start = screen.getByTestId('card-start');
      expect(start).toHaveProperty('disabled', true);
      expect(start.getAttribute('title')).toBe('Blocked by #199, #204');
    });

    it('names a cross-repo blocker as owner/repo#number', () => {
      renderComposer([{ repo: 'acme/other', number: 7 }]);

      expect(screen.getByTestId('card-start').getAttribute('title')).toBe('Blocked by acme/other#7');
    });

    it('an empty blockers array leaves Start enabled — a body-blocked item never gates it', () => {
      renderComposer([]);

      const start = screen.getByTestId('card-start');
      expect(start).toHaveProperty('disabled', false);
      expect(start.getAttribute('title')).toBeNull();
    });

    it('also disables Launch and run, with the same blocked title', () => {
      useUiStore.setState({ launchAndRunEnabled: true });
      renderComposer([{ repo: '', number: 199 }]);

      const launchAndRun = screen.getByTestId('card-launch-and-run');
      expect(launchAndRun).toHaveProperty('disabled', true);
      expect(launchAndRun.getAttribute('title')).toBe('Blocked by #199');
    });
  });
});
