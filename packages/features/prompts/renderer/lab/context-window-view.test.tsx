// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { AssembledPrompt } from '../assemble';
import type { TokenCounts } from '../tokenizer/engine';
import { ContextWindowVisualizer, defaultTargetModel } from './context-window-view';

// jsdom: roles, text and attributes only; no layout is asserted.
afterEach(cleanup);

const assembled = (user: number): AssembledPrompt => ({ system: 'sys', user: 'u'.repeat(user), missing: [], resolved: [], problems: [], injectedTokens: 0 });
const counts = (n: number): TokenCounts => ({ claude: n, o200k: n, llama3: n }) as TokenCounts;

describe('ContextWindowVisualizer', () => {
  it('shows the share of the window and the four segments', () => {
    render(<ContextWindowVisualizer assembled={assembled(100)} counts={counts(20_000)} />);
    expect(screen.getByRole('meter', { name: /context window used/ }).getAttribute('data-level')).toBe('ok');
    expect(screen.getByRole('button', { name: /Tools \/ safety padding/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /User instructions/ })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('warns past 80% and reports the overflow past 100%', () => {
    const { rerender } = render(<ContextWindowVisualizer assembled={assembled(100)} counts={counts(165_000)} targetModels={['claude-haiku-4-5']} />);
    expect(screen.getByRole('alert').textContent).toMatch(/Past 80%/);
    rerender(<ContextWindowVisualizer assembled={assembled(100)} counts={counts(250_000)} targetModels={['claude-haiku-4-5']} />);
    expect(screen.getByRole('alert').textContent).toMatch(/Over the window/);
  });
  it('switches the target model and selects a segment on click', () => {
    render(<ContextWindowVisualizer assembled={assembled(100)} counts={counts(150_000)} />);
    fireEvent.change(screen.getByLabelText('Target model'), { target: { value: 'grok-4-fast' } });
    expect(screen.getByRole('meter', { name: /Grok 4 Fast/ })).toBeTruthy();
    const system = screen.getByRole('button', { name: /System prompt/ });
    fireEvent.click(system);
    expect(system.getAttribute('aria-pressed')).toBe('true');
  });
  it('waits for counts', () => {
    render(<ContextWindowVisualizer assembled={null} counts={null} />);
    expect(screen.getByText('Counting…')).toBeTruthy();
  });
  it('defaults to a template target model it knows, else the first', () => {
    expect(defaultTargetModel(['nope', 'gpt-5-mini']).id).toBe('gpt-5-mini');
    expect(defaultTargetModel([]).id).toBe(defaultTargetModel(undefined).id);
  });
});
