import { SEVERITY_ORDER, SEVERITY_STYLE } from '@midnite/studio-frame';
import type { SecurityFinding } from '@midnite/studio-shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultLoopsHost } from './default-host';
import { GuardFindingsTrigger } from './guard-findings-trigger';
import { LoopsHostProvider, type LoopsTooltipProps } from './host';

const makeFinding = (over: Partial<SecurityFinding>): SecurityFinding => ({
  id: 'f1',
  fingerprint: 'fp1',
  source: 'guard',
  severity: 'high',
  category: 'vulnerability',
  title: 'CVE-1',
  detail: 'detail',
  evidence: [],
  remediation: [],
  firstSeen: 1,
  lastSeen: 2,
  count: 1,
  status: 'open',
  ...over,
});

function FakeTooltip({ label, children }: LoopsTooltipProps) {
  return (
    <div data-testid="fake-tooltip" data-label={String(label)}>
      {children}
    </div>
  );
}

const host = { ...createDefaultLoopsHost('studio'), Tooltip: FakeTooltip };
const wrap = (ui: ReactElement) => <LoopsHostProvider host={host}>{ui}</LoopsHostProvider>;

beforeEach(() => {
  window.midniteStudio = {
    vanguard: {
      findings: {
        list: vi.fn().mockResolvedValue({
          findings: [
            makeFinding({ id: 'c1', severity: 'critical' }),
            makeFinding({ id: 'h1', severity: 'high' }),
            makeFinding({ id: 'h2', severity: 'high' }),
            makeFinding({ id: 'r1', severity: 'low', status: 'resolved' }),
          ],
        }),
        onChanged: () => () => undefined,
      },
    },
  } as unknown as typeof window.midniteStudio;
});

afterEach(() => {
  cleanup();
  window.midniteStudio = undefined;
  vi.clearAllMocks();
});

describe('GuardFindingsTrigger', () => {
  it('renders resting shield icon + open total on active theme background and all 5 severity chips in hover breakdown', async () => {
    const onToggle = vi.fn();
    render(wrap(<GuardFindingsTrigger open={false} onToggle={onToggle} />));

    await waitFor(() => expect(screen.getByTestId('guard-findings-total').textContent).toBe('3'));
    const trigger = screen.getByTestId('guard-findings-trigger');
    expect(trigger.className).toContain('bg-background');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    // Closed state passes empty label so Tooltip stays mounted stably without popping over the expanding pill.
    expect(screen.getByTestId('fake-tooltip').getAttribute('data-label')).toBe('');

    const breakdown = screen.getByTestId('guard-findings-breakdown');
    expect(breakdown.className).toContain('grid-cols-[0fr]');
    expect(breakdown.className).toContain('grid-rows-[0fr]');
    expect(breakdown.textContent).toContain('Findings');
    for (const severity of SEVERITY_ORDER) {
      const chip = breakdown.querySelector(`[data-severity-chip="${severity}"]`) as HTMLElement;
      expect(chip).not.toBeNull();
      const [dot, count, label] = Array.from(chip.children) as HTMLElement[];
      expect(dot?.className).toContain(SEVERITY_STYLE[severity].fill);
      expect(count?.className).toContain('text-foreground');
      expect(label?.className).toContain(SEVERITY_STYLE[severity].text);
      expect(label?.textContent).toBe(SEVERITY_STYLE[severity].label);
      if (severity === 'critical') expect(count?.textContent).toBe('1');
      if (severity === 'high') expect(count?.textContent).toBe('2');
      if (severity === 'medium' || severity === 'low' || severity === 'info') {
        expect(count?.textContent).toBe('0');
        expect(chip.className).toContain('opacity-55');
      }
    }

    fireEvent.click(trigger);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('keeps the exact same button DOM node across open toggles so focus is never lost', async () => {
    const { rerender } = render(wrap(<GuardFindingsTrigger open={false} onToggle={() => undefined} />));
    await waitFor(() => expect(screen.getByTestId('guard-findings-total').textContent).toBe('3'));
    const before = screen.getByTestId('guard-findings-trigger');
    before.focus();
    expect(document.activeElement).toBe(before);

    rerender(wrap(<GuardFindingsTrigger open={true} onToggle={() => undefined} />));
    const whileOpen = screen.getByTestId('guard-findings-trigger');
    expect(whileOpen).toBe(before);
    expect(document.activeElement).toBe(before);
    expect(whileOpen.getAttribute('aria-expanded')).toBe('true');
    expect(whileOpen.className).toContain('ring-primary/40');
    expect(screen.getByTestId('guard-findings-breakdown').className).toContain('grid-rows-[0fr]');
    expect(screen.getByTestId('fake-tooltip').getAttribute('data-label')).toBe('Close Guard findings (Esc)');

    rerender(wrap(<GuardFindingsTrigger open={false} onToggle={() => undefined} />));
    expect(screen.getByTestId('guard-findings-trigger')).toBe(before);
  });

  it('degrades calmly to 0 when bridge().vanguard is absent', () => {
    window.midniteStudio = {} as unknown as typeof window.midniteStudio;
    render(wrap(<GuardFindingsTrigger open={false} onToggle={() => undefined} />));
    expect(screen.getByTestId('guard-findings-total').textContent).toBe('0');
  });
});
