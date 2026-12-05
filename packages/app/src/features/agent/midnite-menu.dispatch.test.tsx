import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MIDNITE_INSTALL_COMMAND } from '@midnite/studio-shared';

import { fixtures } from '../../../test-support/fixtures';
import type { MockFixtures } from '../../../test-support/mock-bridge';
import { renderView } from '../../../test-support/render';
import { DEFAULT_AGENT_SKILLS, useUiStore } from '../../store/ui-store';
import { RepoLifecycleMenu } from '../repos/repo-lifecycle-actions';
import { AgentPage } from '../settings/settings-pages/agent-page';
import { useTerminalStore } from '../terminal/terminal-store';
import { MidniteMenu } from './midnite-menu';
import { TitleBarMidniteMenu } from './title-bar-midnite-menu';

/*
  Vitest twin of the e2e tests this replaced in `e2e/midnite-menu.spec.ts`: the real menus, the real
  ContextMenu (through DialogHost), the real skill hand-off, the real terminal store and the real mock
  bridge. The pty's `initialInput` is the terminal store's `pendingInput` for the session (what the
  terminal view hands the bridge on creation) and the panel opening is `terminalOpen`. What stays in e2e
  is what needs a real browser: the row's DOM order across three controls, the computed colours and
  opacity, the gradient border, and the submenu's position inside the window.
*/
const REPO = 'midnite-studio';
const PROPS = { repoId: 'repo', repoName: REPO, cwd: '/tmp/midnite-studio' };

const flush = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
const pending = () => Object.values(useTerminalStore.getState().pendingInput);
const sessions = () => useTerminalStore.getState().sessions;

beforeEach(() => {
  useTerminalStore.setState({ sessions: [], activeId: null, states: {}, activity: {}, pendingInput: {} });
  useUiStore.setState({
    agentSkills: { ...DEFAULT_AGENT_SKILLS },
    primaryAgent: 'claude',
    terminalOpen: false,
    selectedRepoId: null,
    selectedWorktreePath: null,
  });
});
afterEach(() => cleanup());

async function openMenu(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  return (await screen.findAllByRole('menu'))[0]!;
}

async function openMidnite(group = 'Tasks') {
  await openMenu(`Run a midnite skill on ${REPO}`);
  fireEvent.mouseEnter(screen.getByRole('menuitem', { name: group, exact: true }).parentElement!);
  await waitFor(() => expect(screen.getAllByRole('menu')).toHaveLength(2));
}

const buildTask = () => screen.getByRole('menuitem', { name: 'Build Task', exact: true });

describe('the entries type a skill into a session', () => {
  it('an entry opens a Claude session with its skill typed, not run', async () => {
    renderView(<MidniteMenu {...PROPS} />, { fixtures });
    await flush();
    await openMidnite();
    fireEvent.click(buildTask());

    expect(useUiStore.getState().terminalOpen).toBe(true);
    expect(pending()).toEqual(["claude '/midnite-build'"]);
    // Pressing Return is the confirmation, so a mis-clicked menu cannot set an agent loose on a repo.
    expect(pending()[0]).not.toContain('\r');
    expect(pending()[0]).not.toContain('\n');
  });

  it('pointing the entry at another skill in Settings changes what it sends', async () => {
    renderView(<AgentPage />, { fixtures });
    const field = (await screen.findByRole('textbox', { name: 'Skill for Build Task' })) as HTMLInputElement;
    expect(field.value).toBe('/midnite-build');
    fireEvent.change(field, { target: { value: '/midnite-address-issue' } });

    // The reset link is the "this has drifted from the default" signal: exactly one, exactly now.
    expect(screen.getAllByRole('button', { name: 'Reset' })).toHaveLength(1);
    cleanup();

    renderView(<MidniteMenu {...PROPS} />, { fixtures });
    await flush();
    await openMidnite();
    fireEvent.click(buildTask());
    expect(pending()).toEqual(["claude '/midnite-address-issue'"]);
  });

  it('switching the primary agent in Settings changes which binary and prefix the menu types', async () => {
    renderView(<AgentPage />, { fixtures });
    fireEvent.click(await screen.findByRole('button', { name: 'Codex', exact: true }));
    expect(useUiStore.getState().primaryAgent).toBe('codex');
    cleanup();

    renderView(<MidniteMenu {...PROPS} />, { fixtures });
    await flush();
    await openMidnite();
    fireEvent.click(buildTask());
    // Codex reads `$name`, not `/name`, for a custom skill, and only runs a prompt behind `exec`.
    expect(pending()).toEqual(["codex exec '$midnite-build'"]);
  });
});

describe('Setup and Update', () => {
  it('head the lifecycle menu, above Install and behind a divider', async () => {
    renderView(<RepoLifecycleMenu {...PROPS} />, { fixtures });
    const menu = await openMenu(`Set up, install, build, test or launch ${REPO}`);

    expect(within(menu).getAllByRole('menuitem').map((node) => node.textContent)).toEqual([
      'Add to group',
      'Add to Favourites',
      'Set up this repo',
      'Add Skills to user level',
      'Update Midnite Studio',
      'Install',
      'Build',
      'Test',
      'Launch',
    ]);
    // One rule under the group/favourite section, one keeping the pair from reading as lifecycle verbs.
    expect(menu.querySelectorAll('hr')).toHaveLength(2);
  });

  it('head the title bar midnite menu, ahead of Install/Build/Test/Launch', async () => {
    renderView(<TitleBarMidniteMenu {...PROPS} />, { fixtures });
    const menu = await openMenu(`Midnite actions for ${REPO}`);

    const labels = within(menu).getAllByRole('menuitem').map((node) => node.textContent);
    expect(labels.slice(0, 7)).toEqual([
      'Set up this repo',
      'Add Skills to user level',
      'Update Midnite Studio',
      'Install',
      'Build',
      'Test',
      'Launch',
    ]);
    // One rule ahead of the skill groups, one ahead of the lifecycle verbs.
    expect(menu.querySelectorAll('hr')).toHaveLength(2);
  });

  it('Setup opens a dialog that renders the plan, grouped by status', async () => {
    const data: MockFixtures = {
      ...fixtures,
      scaffoldPlanResult: {
        ok: true,
        value: {
          targetRoot: '/tmp/repo',
          templateVersion: '1.0.0',
          entries: [
            { path: '.claude/skills/midnite-build/SKILL.md', status: 'create', bytes: 10 },
            { path: 'CLAUDE.md', status: 'locally-edited', bytes: 20 },
          ],
        },
      },
    };
    renderView(<RepoLifecycleMenu {...PROPS} />, { fixtures: data });
    await openMenu(`Set up, install, build, test or launch ${REPO}`);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Set up this repo', exact: true }));

    const dialog = await screen.findByRole('dialog', { name: 'Set up this repo' });
    expect(await within(dialog).findByText('.claude/skills/midnite-build/SKILL.md')).toBeTruthy();
    expect(within(dialog).getByText('CLAUDE.md')).toBeTruthy();
    // No terminal opened: Setup previews, it never blindly writes.
    expect(useUiStore.getState().terminalOpen).toBe(false);
    expect(sessions()).toHaveLength(0);
  });

  it('Update runs the release installer outside the Midnite Studio checkout', async () => {
    renderView(<RepoLifecycleMenu {...PROPS} />, { fixtures });
    // The menu is built at open time, so let the checkout probe answer first (Update is disabled until it does).
    await flush();
    await openMenu(`Set up, install, build, test or launch ${REPO}`);

    // The default fixture has no `install-local.mjs`, so the checkout probe reads "not this checkout".
    const update = screen.getByRole('menuitem', { name: 'Update Midnite Studio', exact: true });
    expect((update as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(update);

    expect(useUiStore.getState().terminalOpen).toBe(true);
    expect(pending()).toEqual([`${MIDNITE_INSTALL_COMMAND}\r`]);
  });

  it('Update types and runs the install command on the Midnite Studio checkout', async () => {
    const data: MockFixtures = {
      ...fixtures,
      fsFiles: {
        'repo:packages/desktop/scripts/install-local.mjs': {
          kind: 'text',
          content: '// installs the packaged build',
          size: 10,
        },
      },
    };
    renderView(<RepoLifecycleMenu {...PROPS} />, { fixtures: data });
    await flush();
    await openMenu(`Set up, install, build, test or launch ${REPO}`);

    const update = screen.getByRole('menuitem', { name: 'Update Midnite Studio', exact: true });
    expect((update as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(update);

    expect(useUiStore.getState().terminalOpen).toBe(true);
    // The literal shell command, NOT wrapped as an argument to an agent CLI, and run immediately.
    expect(pending()).toEqual(['moon run desktop:install-local\r']);
    expect(sessions().at(-1)?.kind).toBe('shell');
  });
});
