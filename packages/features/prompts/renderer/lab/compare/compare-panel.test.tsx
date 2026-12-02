// @vitest-environment jsdom
// vitest: the comparison panel — nothing sent before Run, the hosted-model confirm, the matrix, the diff, bookmarking
// and cancel-on-unmount. Roles, text and calls only; no layout, so no real browser is needed.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PromptRunBookmark } from '@midnite/studio-shared';

import { ComparePanel, historyOutput, type ComparePanelProps } from './compare-panel';
import type { ComparisonTarget, TargetRunner } from './run';

const t = (id: string, extra: Partial<ComparisonTarget> = {}): ComparisonTarget => ({
  id,
  label: id,
  engine: 'ollama',
  agentProfileId: null,
  model: id,
  kind: 'ollama',
  hosted: false,
  available: true,
  ...extra,
});

const echo =
  (outputs: Record<string, string>): TargetRunner =>
  async (target, _p, { onEvent }) => {
    onEvent({ kind: 'delta', text: outputs[target.id] ?? '' });
    return { status: 'done' };
  };

function renderPanel(props: Partial<ComparePanelProps> = {}) {
  const all: ComparePanelProps = {
    prompt: 'PROMPT',
    promptReady: true,
    useTargets: () => [t('llama'), t('qwen')],
    runner: echo({ llama: 'one\ntwo', qwen: 'one\nthree' }),
    history: [],
    onBookmark: vi.fn(),
    onRemoveBookmark: vi.fn(),
    confirm: vi.fn((_b: string, go: () => void) => go()),
    onClose: vi.fn(),
    ...props,
  };
  return { ...render(<ComparePanel {...all} />), props: all };
}

afterEach(cleanup);

describe('ComparePanel', () => {
  it('says so honestly when no model is available, and offers no Run', () => {
    renderPanel({ useTargets: () => [t('llama', { available: false, reason: 'Ollama is not running' })] });
    expect(screen.getByText('No model available to compare')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Run/ })).toBeNull();
  });

  it('sends nothing until Run, then shows each output with its timings and a diff between them', async () => {
    const runner = vi.fn(echo({ llama: 'one\ntwo', qwen: 'one\nthree' }));
    renderPanel({ runner });
    expect(runner).not.toHaveBeenCalled();
    const run = screen.getByRole('button', { name: /^Run/ }) as HTMLButtonElement;
    expect(run.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/llama/));
    fireEvent.click(screen.getByLabelText(/qwen/));
    fireEvent.click(screen.getByRole('button', { name: 'Run on 2 models' }));
    await waitFor(() => expect(screen.getAllByText('Done')).toHaveLength(2));
    expect(runner).toHaveBeenCalledTimes(2);
    expect(runner.mock.calls[0]![1]).toBe('PROMPT');
    expect(screen.getByTestId('compare-cell-llama').textContent).toContain('one\ntwo');
    expect(screen.getAllByText('First token')).toHaveLength(2);
    const diff = screen.getByTestId('compare-plain-diff');
    const kinds = [...diff.querySelectorAll('[data-kind]')].map((el) => `${el.getAttribute('data-kind')}:${el.textContent?.slice(1)}`);
    expect(kinds).toEqual(['ctx:one', 'del:two', 'add:three']);
  });

  it('asks before sending to a hosted model and sends nothing when declined', () => {
    const runner = vi.fn(echo({}));
    const confirm = vi.fn();
    renderPanel({ runner, confirm, useTargets: () => [t('claude', { hosted: true, kind: 'agent', engine: 'claude', model: null })] });
    fireEvent.click(screen.getByLabelText(/claude/));
    fireEvent.click(screen.getByRole('button', { name: 'Run on 1 model' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('hosted model'), expect.any(Function));
    expect(runner).not.toHaveBeenCalled();
  });

  it('bookmarks a finished output with its note and metrics', async () => {
    const onBookmark = vi.fn();
    renderPanel({ onBookmark });
    fireEvent.click(screen.getByLabelText(/llama/));
    fireEvent.click(screen.getByRole('button', { name: 'Run on 1 model' }));
    await waitFor(() => expect(screen.getByText('Done')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Evaluation note for llama'), { target: { value: 'Concise' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bookmark as preferred' }));
    const saved = onBookmark.mock.calls[0]![0] as PromptRunBookmark;
    expect(saved).toMatchObject({ engine: 'ollama', model: 'llama', label: 'llama', output: 'one\ntwo', note: 'Concise' });
    expect(saved.totalMs).toBeGreaterThanOrEqual(0);
    expect((screen.getByRole('button', { name: 'Bookmarked' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('does not run while the prompt is still assembling', () => {
    renderPanel({ promptReady: false });
    fireEvent.click(screen.getByLabelText(/llama/));
    expect((screen.getByRole('button', { name: /^Run/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('cancels a running model when the panel unmounts', async () => {
    let signal: AbortSignal | null = null;
    const runner: TargetRunner = (_t, _p, opts) =>
      new Promise((resolve) => {
        signal = opts.signal;
        opts.signal.addEventListener('abort', () => resolve({ status: 'cancelled' }));
      });
    const { unmount } = renderPanel({ runner });
    fireEvent.click(screen.getByLabelText(/llama/));
    fireEvent.click(screen.getByRole('button', { name: 'Run on 1 model' }));
    await waitFor(() => expect(signal).not.toBeNull());
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    act(() => unmount());
    expect(signal!.aborted).toBe(true);
  });

  it('lists the template history and removes a bookmark', () => {
    const onRemoveBookmark = vi.fn();
    const history: PromptRunBookmark[] = [
      { id: 'b1', at: '2026-12-02T10:00:00.000Z', engine: 'ollama', model: 'llama', label: 'llama', output: 'kept', note: 'best', ttftMs: 120, totalMs: 900, estimatedTokens: 4, reportedTokens: null },
    ];
    renderPanel({ history, onRemoveBookmark });
    expect(screen.getByText('best')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove bookmark llama' }));
    expect(onRemoveBookmark).toHaveBeenCalledWith('b1');
  });

  it('does not start a run when the hosted confirm is answered after the panel closed', () => {
    const runner = vi.fn(echo({}));
    let go: (() => void) | null = null;
    const { unmount } = renderPanel({ runner, confirm: (_b, ok) => (go = ok), useTargets: () => [t('claude', { hosted: true })] });
    fireEvent.click(screen.getByLabelText(/claude/));
    fireEvent.click(screen.getByRole('button', { name: 'Run on 1 model' }));
    act(() => unmount());
    go!();
    expect(runner).not.toHaveBeenCalled();
  });
});

describe('historyOutput', () => {
  it('keeps a short answer whole and marks a cut one', () => {
    expect(historyOutput({ output: 'short', status: 'done' })).toBe('short');
    expect(historyOutput({ output: 'short', status: 'truncated' })).toMatch(/\(truncated\)$/);
    const long = historyOutput({ output: 'x'.repeat(20_000), status: 'done' });
    expect(long.length).toBeLessThanOrEqual(8_000);
    expect(long).toMatch(/\(truncated\)$/);
  });
});
