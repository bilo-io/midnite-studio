// vitest/jsdom: the Problems panel (Phase 142 Theme G): the debounced hook (fake timers), the rows, the chips, and the
// editor's Save. No browser capability is needed, so this stays out of Playwright.
import type { LevelIssue } from '@midnite/studio-shared';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useBottomPanelStore } from '@midnite/studio-frame';

import { toEditLevel } from './level-edit-model';
import { LevelProblemsPanel, PROBLEMS_PANEL_ID } from './level-problems-panel';
import { countBySeverity, filterIssues, issueRef, savedWithErrorsNotice, validateOpenLevel } from './level-problems-model';
import { blankLevel } from './test-helpers';
import { useLevelProblems } from './use-level-problems';

const dupes = [
  { id: 100, name: '', type: 'spawn', x: 8, y: 8 },
  { id: 100, name: '', type: 'spawn', x: 16, y: 16 },
];
/** The blank level plus two objects sharing an id: one `level/duplicate-id` error. */
const level = () => {
  const l = toEditLevel(blankLevel())!;
  l.layers = [...l.layers, { id: 40, name: 'objects', type: 'objectgroup', objects: dupes } as never];
  return l;
};
const issue = (severity: LevelIssue['severity'], over: Partial<LevelIssue> = {}): LevelIssue => ({ rule: 'level/no-spawn', severity, message: `${severity} message`, ...over });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('model', () => {
  it('validates with the manifest context and finds the duplicate id', () => {
    expect(validateOpenLevel(level(), null).some((i) => i.rule === 'level/duplicate-id')).toBe(true);
  });
  it('counts and filters by severity', () => {
    const all = [issue('error'), issue('warning'), issue('warning'), issue('info')];
    expect(countBySeverity(all)).toEqual({ error: 1, warning: 2, info: 1 });
    expect(filterIssues(all, new Set(['warning'])).length).toBe(2);
  });
  it('resolves an issue to the layer that owns the object, and null when it is gone', () => {
    const l = level();
    l.layers = [{ id: 7, name: 'o', type: 'objectgroup', objects: [{ id: 3, name: '', type: 'spawn', x: 0, y: 0 }] } as never];
    expect(issueRef(l, issue('error', { objectId: 3 }))).toEqual({ layerId: 7, objectId: 3 });
    expect(issueRef(l, issue('error', { objectId: 3, layerId: 99 }))).toEqual({ layerId: 7, objectId: 3 });
    expect(issueRef(l, issue('error', { objectId: 9 }))).toBeNull();
    expect(issueRef(l, issue('error'))).toBeNull();
  });
  it('words the saved-with-errors notice only when there are errors', () => {
    expect(savedWithErrorsNotice([issue('warning')])).toBeNull();
    expect(savedWithErrorsNotice([issue('error'), issue('error')])).toContain('2 errors');
  });
});

describe('useLevelProblems', () => {
  beforeEach(() => vi.useFakeTimers());

  it('G1: re-validates 300 ms after the last edit, not on every change', () => {
    const a = level();
    const { result, rerender } = renderHook(({ l }) => useLevelProblems(l, null), { initialProps: { l: a } });
    expect(result.current).toEqual([]);
    act(() => void vi.advanceTimersByTime(0));
    const first = result.current;
    expect(first.some((i) => i.rule === 'level/duplicate-id')).toBe(true);

    // Three quick edits: nothing recomputes until 300 ms after the last.
    const b = { ...a, layers: [...a.layers] };
    const c = { ...a, layers: [...a.layers] };
    const d = { ...a, layers: [...a.layers.slice(0, -1), { id: 50, name: 'objects', type: 'objectgroup', objects: [dupes[0]] } as never] };
    rerender({ l: b });
    act(() => void vi.advanceTimersByTime(200));
    rerender({ l: c });
    act(() => void vi.advanceTimersByTime(200));
    rerender({ l: d });
    act(() => void vi.advanceTimersByTime(299));
    expect(result.current).toBe(first);
    act(() => void vi.advanceTimersByTime(1));
    expect(result.current).not.toBe(first);
    expect(result.current.some((i) => i.rule === 'level/duplicate-id')).toBe(false);
  });

  it('does no work for an unchanged level, and none while disabled', () => {
    const a = level();
    const { result, rerender } = renderHook(({ on }) => useLevelProblems(a, null, on), { initialProps: { on: true } });
    act(() => void vi.advanceTimersByTime(0));
    const first = result.current;
    rerender({ on: true });
    act(() => void vi.advanceTimersByTime(1000));
    expect(result.current).toBe(first);
    expect(vi.getTimerCount()).toBe(0);
    rerender({ on: false });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('LevelProblemsPanel', () => {
  const l = (() => {
    const e = level();
    e.layers = [{ id: 7, name: 'o', type: 'objectgroup', objects: [{ id: 3, name: '', type: 'spawn', x: 0, y: 0 }] } as never];
    return e;
  })();
  const issues = [issue('error', { message: 'bad thing', objectId: 3 }), issue('warning', { message: 'meh thing' }), issue('info', { message: 'fyi thing' })];
  const open = () => useBottomPanelStore.setState({ panels: { [PROBLEMS_PANEL_ID]: { size: 160, collapsed: false } } } as never);
  beforeEach(() => useBottomPanelStore.setState({ panels: {} } as never));

  it('starts collapsed with a badge on its header', () => {
    render(<LevelProblemsPanel level={l} issues={issues} onSelect={vi.fn()}><div /></LevelProblemsPanel>);
    expect(screen.queryByTestId('level-problems-list')).toBeNull();
    const badge = screen.getByTestId('level-problems-badge');
    expect(badge.textContent).toBe('3');
    expect(badge.getAttribute('data-severity')).toBe('error');
  });

  it('shows no badge when there are no problems', () => {
    render(<LevelProblemsPanel level={l} issues={[]} onSelect={vi.fn()}><div /></LevelProblemsPanel>);
    expect(screen.queryByTestId('level-problems-badge')).toBeNull();
  });

  it('G2: clicking a row selects its object', () => {
    open();
    const onSelect = vi.fn();
    render(<LevelProblemsPanel level={l} issues={issues} onSelect={onSelect}><div /></LevelProblemsPanel>);
    fireEvent.click(screen.getByText('bad thing'));
    expect(onSelect).toHaveBeenCalledWith({ layerId: 7, objectId: 3 });
    fireEvent.click(screen.getByText('meh thing'));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('G4: severity chips hide and restore rows', () => {
    open();
    render(<LevelProblemsPanel level={l} issues={issues} onSelect={vi.fn()}><div /></LevelProblemsPanel>);
    expect(screen.getAllByTestId('level-problems-row').length).toBe(3);
    fireEvent.click(screen.getByTestId('level-problems-chip-warning'));
    expect(screen.queryByText('meh thing')).toBeNull();
    expect(screen.getAllByTestId('level-problems-row').length).toBe(2);
    fireEvent.click(screen.getByTestId('level-problems-chip-warning'));
    expect(screen.getByText('meh thing')).toBeTruthy();
  });
});
