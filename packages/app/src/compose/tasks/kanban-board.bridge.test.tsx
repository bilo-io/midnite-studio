import { cleanup, fireEvent, screen, waitFor, within } from '../../../test-support/tasks-render';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fixtures } from '../../../test-support/fixtures';
import type { MockFixtures } from '../../../test-support/mock-bridge';
import { renderView } from '../../../test-support/render';
import { TasksView } from '@midnite/studio-feature-tasks/renderer/testing';
import { useTerminalStore } from '../../features/terminal/terminal-store';
import { useUiStore } from '../../store/ui-store';

/**
 * Migrated from `e2e/kanban.spec.ts` (Phase 116 Theme C, wave 2b): the card-detail history and the
 * Play button's skill picker, through the real mock bridge. What `kanban.spec.ts` keeps needs a real
 * pointer drag (every drop test), computed CSS (the glow ramp) or xterm (the `>_` reveal tests).
 * The pty traffic the e2e read off `__mstudioPty` is `pendingInput` on the terminal store here.
 */

const MAIN = '/tmp/midnite-studio';

const REMOTES = [
  {
    name: 'origin',
    fetchUrl: 'git@github.com:bilo-io/midnite-studio.git',
    pushUrl: 'git@github.com:bilo-io/midnite-studio.git',
    forge: { host: 'github.com', owner: 'bilo-io', repo: 'midnite-studio', kind: 'github' },
  },
];

const BOARD = {
  id: 'PVT_1',
  number: 7,
  title: 'Roadmap',
  url: 'https://github.com/orgs/bilo-io/projects/7',
  closed: false,
};

const STATUS_FIELD = {
  id: 'FIELD_status',
  name: 'Status',
  dataType: 'single_select' as const,
  options: [
    { id: 'OPT_todo', name: 'Todo', color: 'GRAY' },
    { id: 'OPT_done', name: 'Done', color: 'GREEN' },
  ],
};

const issue = (n: number, id: string, node: string, title: string) => ({
  id,
  content: {
    type: 'issue' as const,
    id: node,
    number: n,
    title,
    url: `https://github.com/bilo-io/midnite-studio/issues/${n}`,
    state: 'OPEN' as const,
    assignees: [],
    body: '',
    labels: [],
    linkedPrs: [],
    dependencies: { blockedBy: [], parent: null, subIssues: [], blockedByTruncated: false, subIssuesTruncated: false },
  },
  fieldValues: {
    FIELD_status: { fieldId: 'FIELD_status', dataType: 'single_select' as const, optionId: 'OPT_todo', name: 'Todo' },
  },
});

const baseFixtures = (): MockFixtures => ({
  ...fixtures,
  remotes: REMOTES,
  refs: [],
  statusEntries: [],
  statusByWorktree: { [MAIN]: [] },
  forge: { cli: { reason: 'ready' } },
  forgeProject: {
    projects: [BOARD],
    fields: { [BOARD.id]: [STATUS_FIELD] },
    items: {
      [BOARD.id]: [issue(42, 'PVTI_1', 'I_1', 'Wire the write path'), issue(43, 'PVTI_2', 'I_2', 'A card nobody touches')],
    },
  },
});

/** Land on the Projects view, in Board mode, with the one seeded board picked. */
async function openBoard(uiState: Record<string, unknown> = {}): Promise<void> {
  renderView(<TasksView />, {
    fixtures: baseFixtures(),
    uiState: { selectedRepoId: 'repo-1', selectedWorktreePath: MAIN, ...uiState },
  });
  await screen.findByRole('combobox', { name: 'Task source' });
  fireEvent.change(screen.getByRole('combobox', { name: 'Task source' }), { target: { value: BOARD.id } });
  await screen.findByText('Wire the write path');
  fireEvent.click(
    within(screen.getByTestId('projects-view-mode-slot')).getByRole('button', { name: 'Board view' }),
  );
  await screen.findByTestId('board-view');
}

/** The board card (the open detail pane repeats the title, so take the first match under a card root). */
const cardOf = (title: string) =>
  screen
    .getAllByText(title)
    .map((el) => el.closest('[data-card-id]'))
    .find((el): el is HTMLElement => el !== null)!;

beforeEach(() => {
  useTerminalStore.setState({ sessions: [], activeId: null, states: {}, activity: {}, pendingInput: {} });
});

afterEach(() => {
  cleanup();
  useUiStore.setState({ cardSkillByTask: {} });
});

describe('card-detail panel history (Theme D)', () => {
  it('opening a second card, then Back, returns to the first', async () => {
    await openBoard();

    // `panel-stack` briefly mounts both panes during its slide; the current one is the later sibling.
    const current = () => screen.getAllByTestId('card-detail').at(-1)!;
    fireEvent.click(screen.getByText('Wire the write path'));
    await waitFor(() => expect(current().textContent).toContain('Wire the write path'));

    fireEvent.click(screen.getByText('A card nobody touches'));
    await waitFor(() => expect(current().textContent).toContain('A card nobody touches'));

    fireEvent.click(within(screen.getByTestId('board-view')).getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(current().textContent).toContain('Wire the write path'));
  });
});

describe('Play button — the card skill picker', () => {
  it('free text typed into the skill combobox is what Play sends, verbatim, with no menu', async () => {
    await openBoard();

    fireEvent.click(screen.getByText('Wire the write path'));
    const picker = within(screen.getAllByTestId('card-detail').at(-1)!).getByRole('combobox', {
      name: 'Skill',
    }) as HTMLInputElement;
    // Prepopulated for an ad hoc card nobody has chosen a skill for.
    expect(picker.value).toBe('/midnite-build-adhoc');
    fireEvent.change(picker, { target: { value: '/midnite-build 98 D' } });
    fireEvent.keyDown(picker, { key: 'Enter' });

    fireEvent.click(within(cardOf('Wire the write path')).getByTestId('card-play-agent'));

    expect(screen.queryByRole('menu')).toBeNull();
    const sessions = useTerminalStore.getState().sessions;
    expect(sessions).toHaveLength(1);
    const typed = useTerminalStore.getState().pendingInput[sessions[0]!.id];
    expect(typed).toContain("'/midnite-build 98 D https://github.com/bilo-io/midnite-studio/issues/42'");
    expect(typed).not.toContain('Wire the write path');
    // And the terminal panel was asked to open on it — `revealSession`'s own job.
    expect(useUiStore.getState().terminalOpen).toBe(true);
  });

  it('a card with a skill already set in the detail pane: Play never shows a menu', async () => {
    await openBoard({ cardSkillByTask: { 'PVT_1:PVTI_2': 'brainstorm' } });

    fireEvent.click(within(cardOf('A card nobody touches')).getByTestId('card-play-agent'));

    expect(screen.queryByRole('menu')).toBeNull();
    const sessions = useTerminalStore.getState().sessions;
    expect(sessions).toHaveLength(1);
    expect(useTerminalStore.getState().pendingInput[sessions[0]!.id]).toContain(
      '/midnite-plan https://github.com/bilo-io/midnite-studio/issues/43',
    );
  });
});
