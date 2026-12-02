/**
 * The FAB loop console, mounted whole under jsdom (Phase 82 Theme C, wave 6).
 *
 * Moved here from `e2e/fab-loops.spec.ts`: none of these assertions need real layout, CSS or
 * xterm, only the panel, its composers and the mock bridge's run ledger.
 */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fixtures } from '../../test-support/fixtures';
import { renderView } from '../../test-support/render';
import { useUiStore } from '../store/ui-store';
import { FabPanel } from './fab-panel';

afterEach(cleanup);

const PRISTINE = useUiStore.getState();

beforeEach(() => {
  // Composer toggles, choices and schedules persist in the store; every test starts from a clean one.
  useUiStore.setState(PRISTINE, true);
  useUiStore.setState({ fabPanelOpen: true, activeFabTab: 'watchdog', selectedRepoId: 'repo-1' });
});

function mount() {
  return renderView(<FabPanel isOpen width={420} />, { fixtures });
}

/** What the app asked the (fake) main process to record about its runs. */
async function loopRuns(): Promise<Array<Record<string, unknown>>> {
  const bridge = (window as unknown as { midniteStudio: { loopRuns: { list: () => Promise<{ runs: Array<Record<string, unknown>> }> } } }).midniteStudio;
  return (await bridge.loopRuns.list()).runs;
}

const composer = (id: string) => screen.getByTestId(`loop-composer-${id}`);
const tab = (label: string) => screen.getByRole('button', { name: label });

describe('FabPanel', () => {
  it('renders the six loops from the registry, with nothing run on mount', async () => {
    mount();
    for (const label of ['Guard', 'Plan', 'Build', 'Patrol', 'Medic', 'Maintain']) {
      expect(tab(label)).toBeTruthy();
    }
    expect(document.querySelectorAll('.xterm-screen')).toHaveLength(0);
    expect(await loopRuns()).toEqual([]);
  });

  it('the X-close button closes the panel', () => {
    mount();
    fireEvent.click(screen.getByLabelText('Close the Loops Panel'));
    expect(useUiStore.getState().fabPanelOpen).toBe(false);
  });

  it('draws each on/off setting as a switch and each contradiction as radios', () => {
    mount();
    const c = within(composer('watchdog'));
    for (const name of [/^Approve routine PRs$/, 'Review PRs', 'Reply to PRs', 'Security review', 'Triage only', 'Auto-approve clean PRs']) {
      expect(c.getByRole('switch', { name })).toBeTruthy();
    }
    expect(c.getByRole('radiogroup', { name: 'Which PRs' })).toBeTruthy();
    expect(c.getByRole('radio', { name: 'Recommended' })).toBeTruthy();
    expect(c.getByPlaceholderText('Extra instructions…')).toBeTruthy();
  });

  it('every tab offers the autonomy radio, a model and a schedule', () => {
    mount();
    fireEvent.click(tab('Medic'));
    const medic = within(composer('medic'));
    for (const name of ['Dependabot PRs', 'Renovate PRs', 'Triage only']) {
      expect(medic.getByRole('switch', { name })).toBeTruthy();
    }
    for (const [label, id] of [['Plan', 'innovate'], ['Build', 'automate'], ['Medic', 'medic']] as const) {
      fireEvent.click(tab(label));
      const c = within(composer(id));
      expect((c.getByRole('radio', { name: 'Ask me' }) as HTMLInputElement).checked).toBe(true);
      expect(c.getByRole('combobox', { name: 'Provider' })).toBeTruthy();
      expect(c.getByRole('combobox', { name: 'Model' })).toBeTruthy();
      expect((c.getByRole('switch', { name: 'Window' }) as HTMLInputElement).checked).toBe(false);
      expect(c.getByRole('combobox', { name: 'Every' })).toBeTruthy();
      expect(c.getByRole('combobox', { name: 'Days' })).toBeTruthy();
    }
  });

  it('Patrol will not start with every box unchecked, and any skill-naming control re-enables it', async () => {
    mount();
    const c = within(composer('watchdog'));
    const start = () => ({ disabled: c.getByTestId('loop-extras-send').getAttribute('aria-disabled') === 'true' });
    const sw = (name: string) => c.getByRole('switch', { name });
    // The repo list arrives off the bridge, so Start is held until it does.
    await waitFor(() => expect(start().disabled).toBe(false));

    fireEvent.click(sw('Review PRs'));
    await waitFor(() => expect(start().disabled).toBe(true));

    fireEvent.click(sw('Reply to PRs'));
    await waitFor(() => expect(start().disabled).toBe(false));
    fireEvent.click(sw('Reply to PRs'));
    await waitFor(() => expect(start().disabled).toBe(true));

    // A standing rule is not a task.
    fireEvent.click(c.getByRole('radio', { name: 'Recommended' }));
    expect(start().disabled).toBe(true);

    fireEvent.click(sw('Triage only'));
    await waitFor(() => expect(start().disabled).toBe(false));
  });

  it('the tabs you are not looking at are inert', () => {
    mount();
    for (const id of ['guard', 'innovate', 'automate', 'medic', 'overhaul']) {
      expect(document.querySelectorAll(`[inert] [data-testid="loop-composer-${id}"]`)).toHaveLength(1);
    }
    expect(document.querySelectorAll('[inert] [data-testid="loop-composer-watchdog"]')).toHaveLength(0);
  });

  it('Start records a run for the active loop', async () => {
    mount();
    const send = within(composer('watchdog')).getByTestId('loop-extras-send');
    await waitFor(() => expect(send.getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.click(send);
    await waitFor(async () => expect((await loopRuns()).length).toBe(1));
    expect((await loopRuns())[0]?.['loopId']).toBe('watchdog');
  });

  it('Start composes the prompt from every control, in group order', async () => {
    mount();
    const c = within(composer('watchdog'));
    const send = c.getByTestId('loop-extras-send');
    await waitFor(() => expect(send.getAttribute('aria-disabled')).not.toBe('true'));

    // `defaultOn` boxes arrive checked; replying to PRs is the extra pass.
    expect((c.getByRole('switch', { name: 'Review PRs' }) as HTMLInputElement).checked).toBe(true);
    expect((c.getByRole('switch', { name: 'Approve routine PRs' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(c.getByRole('switch', { name: 'Reply to PRs' }));
    fireEvent.click(c.getByRole('radio', { name: 'Ready only' }));
    fireEvent.click(c.getByRole('radio', { name: 'Recommended' }));
    fireEvent.click(c.getByRole('switch', { name: 'Window' }));
    fireEvent.change(c.getByLabelText('Run Patrol from'), { target: { value: '09:00' } });
    fireEvent.change(c.getByLabelText('Run Patrol until'), { target: { value: '17:00' } });

    // react-select: mouseDown opens the menu, rows render into document.body.
    fireEvent.mouseDown(c.getByRole('combobox', { name: 'Model' }));
    fireEvent.click(screen.getByRole('option', { name: 'Opus 5' }));
    // Drop the weekend: clicking a selected day removes it. Reopen between picks, as the menu
    // re-renders (and closes) once the schedule changes under jsdom.
    for (const day of ['Sat', 'Sun']) {
      fireEvent.mouseDown(c.getByRole('combobox', { name: 'Days' }));
      fireEvent.click(await screen.findByRole('option', { name: day }));
    }
    fireEvent.change(c.getByPlaceholderText('Extra instructions…'), { target: { value: 'Skip drafts.' } });
    fireEvent.click(send);

    await waitFor(async () => expect((await loopRuns()).length).toBe(1));
    const [run] = await loopRuns();
    expect(run?.['loopId']).toBe('watchdog');
    // Spelled out rather than imported, as the e2e spec did: `loops.test.ts` pins the constant itself.
    const ROUTINE_PR_FRAGMENT =
      'When reviewing PRs, if an open PR carries the `routine` label and the review finds no critical issues, approve it with a body of just "LGTM" or "🚀" (otherwise leave findings as review comments and do not approve). Do not restrict reviews to `routine` PRs — review all PRs targeted by the rest of the prompt.';
    expect(run?.['composedPrompt']).toBe(
      '/loop /midnite-pr-review /midnite-pr-feedback Look only at PRs that are ready for review — skip drafts. ' +
        `${ROUTINE_PR_FRAGMENT} ` +
        'Do every piece of work in its own git worktree — never edit the primary checkout. ' +
        'Never stop to ask: keep advancing and always take the recommended option. ' +
        'Auto-rotate subagents at 30% context. ' +
        'Work on weekdays only — idle through Saturday and Sunday. ' +
        'Work only between 09:00 and 17:00 local time — outside that window, idle and wait rather than starting new work. ' +
        'Skip drafts.',
    );
    expect(run?.['checkedModifierIds']).toEqual(['pr-review', 'pr-feedback', 'routine', 'worktree-only']);
    expect(run?.['model']).toBe('opus-5');
  });

  it('records the provider choice in the ledger: a Codex run carries no model', async () => {
    mount();
    const c = within(composer('watchdog'));
    const send = c.getByTestId('loop-extras-send');
    await waitFor(() => expect(send.getAttribute('aria-disabled')).not.toBe('true'));

    fireEvent.mouseDown(c.getByRole('combobox', { name: 'Model' }));
    fireEvent.click(screen.getByRole('option', { name: 'Opus 5' }));
    fireEvent.click(send);
    await waitFor(async () => expect((await loopRuns()).length).toBe(1));

    fireEvent.mouseDown(c.getByRole('combobox', { name: 'Provider' }));
    fireEvent.click(screen.getByRole('option', { name: 'Codex' }));
    fireEvent.click(send);
    await waitFor(async () => expect((await loopRuns()).length).toBe(2));
    expect((await loopRuns()).map((run) => run['model'])).toEqual(['opus-5', undefined]);
  });
});
