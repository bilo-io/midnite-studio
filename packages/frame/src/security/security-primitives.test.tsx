import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LuSparkles } from 'react-icons/lu';

import { ControlTooltip, type SecurityTooltipProps } from './control-tooltip';
import { FindingActionButton } from './finding-action-button';
import { AI_DISABLED_CLASS, AI_GLOW_HOVER } from './finding-action-style';
import { SeverityAccordion } from './severity-accordion';

afterEach(cleanup);

function FakeTooltip({ label, side, children }: SecurityTooltipProps) {
  return (
    <div data-testid="portalled-tooltip" data-label={String(label)} data-side={side}>
      {children}
    </div>
  );
}

describe('FindingActionButton', () => {
  it('renders Guardian tone, icon, and sizing for known actions', () => {
    render(
      <FindingActionButton action="update-package" size="xs">
        Update package
      </FindingActionButton>,
    );
    const btn = screen.getByRole('button', { name: 'Update package' });
    expect(btn.getAttribute('data-tone')).toBe('fix');
    expect(btn.className).toContain('emerald-500');
    expect(btn.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('applies AI gradient-border, hover spin, after:hidden, and glow when tone="ai" is enabled', () => {
    render(
      <FindingActionButton tone="ai" icon={LuSparkles}>
        Fix with agent
      </FindingActionButton>,
    );
    const btn = screen.getByRole('button', { name: 'Fix with agent' });
    expect(btn.getAttribute('data-tone')).toBe('ai');
    expect(btn.className).toContain('gradient-border');
    expect(btn.className).toContain('gradient-border--hover');
    expect(btn.className).toContain('after:hidden');
    expect(btn.className).toContain('!border-[1.5px]');
    expect(btn.className).toContain(AI_GLOW_HOVER);
    expect(btn.className).not.toContain('disabled:pointer-events-none');
  });

  it('falls back to neutral disabled classes without gradient or glow when tone="ai" is disabled', () => {
    render(
      <FindingActionButton tone="ai" icon={LuSparkles} disabled>
        Fix with agent
      </FindingActionButton>,
    );
    const btn = screen.getByRole('button', { name: 'Fix with agent' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('data-tone')).toBe('ai');
    expect(btn.className).toContain(AI_DISABLED_CLASS);
    expect(btn.className).not.toContain('gradient-border--hover');
  });
});

describe('SeverityAccordion', () => {
  it('renders a color-coded region with solid count pill, optional new badge, and toggle', () => {
    const onToggle = vi.fn();
    render(
      <SeverityAccordion severity="critical" count={4} newCount={2} open={true} onToggle={onToggle}>
        <div>Row content</div>
      </SeverityAccordion>,
    );
    const region = screen.getByRole('region', { name: 'critical findings' });
    expect(region.className).toContain('border-red-500/35');
    const trigger = screen.getByRole('button', { name: /Critical/i });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.textContent).toContain('2 new');
    expect(trigger.textContent).toContain('4');
    fireEvent.click(trigger);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});

describe('ControlTooltip', () => {
  it('wraps disabled buttons in a focusable span when TooltipComponent is provided', () => {
    render(
      <ControlTooltip TooltipComponent={FakeTooltip} label="Unavailable reason" side="top" disabled>
        <button type="button" disabled>
          Locked
        </button>
      </ControlTooltip>,
    );
    const tip = screen.getByTestId('portalled-tooltip');
    expect(tip.getAttribute('data-label')).toBe('Unavailable reason');
    expect(tip.getAttribute('data-side')).toBe('top');
    const wrapper = tip.firstElementChild as HTMLElement;
    expect(wrapper.tagName).toBe('SPAN');
    expect(wrapper.getAttribute('tabindex')).toBe('0');
    expect(wrapper.className).toContain('[&>*]:pointer-events-none');
    const btn = screen.getByRole('button', { name: 'Locked' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('title')).toBeNull();
  });

  it('falls back to native title attribute when TooltipComponent is omitted, and omits title when label is empty', () => {
    const { rerender } = render(
      <ControlTooltip label="Standalone tooltip" disabled>
        <button type="button" disabled>
          Locked
        </button>
      </ControlTooltip>,
    );
    const btn = screen.getByRole('button', { name: 'Locked' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.title).toBe('Standalone tooltip');

    rerender(
      <ControlTooltip label="">
        <button type="button">Unlocked</button>
      </ControlTooltip>,
    );
    expect(screen.getByRole('button', { name: 'Unlocked' }).getAttribute('title')).toBeNull();
  });
});
