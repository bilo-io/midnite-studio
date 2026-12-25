import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';
import { DEFAULT_GUARD_SWEEP_CONFIG, DEFAULT_LOOPS, type LoopRunRecord, type SecurityFinding } from '@midnite/studio-shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createRef, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultLoopsHost } from './default-host';
import { GuardFindingsFlyout } from './guard-findings';
import { LoopsHostProvider, type LoopsHost, type LoopsTooltipProps } from './host';
import { LoopTab } from './loop-tab';

const makeFinding = (over: Partial<SecurityFinding>): SecurityFinding => ({
  id: 'f-crit',
  fingerprint: 'fp-crit',
  source: 'guard',
  severity: 'critical',
  category: 'vulnerability',
  title: 'GHSA-1 in websocket-driver',
  detail: 'Message corruption vulnerability. Fixed in 0.8.0.',
  evidence: [{ kind: 'path', path: '/repo/package-lock.json' }],
  remediation: [
    { id: 'update-package', name: 'websocket-driver', from: '0.7.5', to: '0.8.0' },
    { id: 'pin-package', name: 'websocket-driver', from: '0.7.5', to: '0.8.0' },
  ],
  firstSeen: 100,
  lastSeen: 200,
  count: 2,
  status: 'open',
  ...over,
});

function FakeTooltip({ label, children }: LoopsTooltipProps) {
  return (
    <div data-tooltip={String(label)} className="inline-flex">
      {children}
    </div>
  );
}

const list = vi.fn();
const act = vi.fn();
const preview = vi.fn();
const setStatus = vi.fn();
const guardSweepNow = vi.fn();

function renderFlyout(ui: ReactElement, hostOverrides?: Partial<LoopsHost>) {
  const kit = createFrameChrome();
  const host = { ...createDefaultLoopsHost('studio'), Tooltip: FakeTooltip, ...hostOverrides };
  return render(
    <FrameChromeProvider chrome={kit.chrome}>
      <LoopsHostProvider host={host}>
        {ui}
        <kit.DialogHost />
      </LoopsHostProvider>
    </FrameChromeProvider>,
  );
}

beforeEach(() => {
  list.mockResolvedValue({
    findings: [
      makeFinding({}),
      makeFinding({
        id: 'f-low',
        fingerprint: 'fp-low',
        severity: 'low',
        category: 'config',
        title: 'Minor header warning',
        detail: 'Add X-Frame-Options.',
        remediation: [{ id: 'mute' }],
        count: 1,
      }),
    ],
  });
  act.mockResolvedValue({ ok: true, value: { actionId: 'mute', detail: 'Muted.' } });
  preview.mockResolvedValue({
    ok: true,
    value: {
      actionId: 'update-package',
      confirm: true,
      title: 'Update websocket-driver?',
      confirmLabel: 'Update',
      summary: 'Updates websocket-driver to 0.8.0 on a new branch.',
      dies: [],
      moves: [],
      pauses: [],
      warnings: [],
      digest: 'dig-1',
    },
  });
  setStatus.mockResolvedValue({ ok: true, value: makeFinding({ status: 'acknowledged' }) });
  guardSweepNow.mockResolvedValue({ ok: true });
  window.midniteStudio = {
    guardSweepNow,
    vanguard: {
      findings: {
        list,
        act,
        preview,
        setStatus,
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

describe('GuardFindingsFlyout', () => {
  it('renders glassy blur flyout anchored top-right, inert when closed and dialog when open', () => {
    const { rerender } = renderFlyout(
      <GuardFindingsFlyout open={false} onClose={() => undefined} />,
    );
    const flyout = screen.getByTestId('guard-findings-flyout');
    expect(flyout.className).toContain('origin-top-right');
    expect(flyout.className).toContain('backdrop-blur-xl');
    expect(flyout.className).toContain('inset-2.5');
    expect(flyout.className).toContain('opacity-0');
    expect(flyout.hasAttribute('inert')).toBe(true);
    expect(screen.queryByRole('dialog', { name: 'Guard findings' })).toBeNull();

    const kit = createFrameChrome();
    const host = { ...createDefaultLoopsHost('studio'), Tooltip: FakeTooltip };
    rerender(
      <FrameChromeProvider chrome={kit.chrome}>
        <LoopsHostProvider host={host}>
          <GuardFindingsFlyout open={true} onClose={() => undefined} />
          <kit.DialogHost />
        </LoopsHostProvider>
      </FrameChromeProvider>,
    );
    expect(screen.getByRole('dialog', { name: 'Guard findings' })).toBe(flyout);
    expect(flyout.className).toContain('opacity-100');
    expect(flyout.hasAttribute('inert')).toBe(false);
  });

  it('dismisses on scrim click, Close button, and Escape (unless an aria-modal dialog is open)', async () => {
    const onClose = vi.fn();
    const triggerRef = createRef<HTMLButtonElement>();
    renderFlyout(
      <>
        <button ref={triggerRef} type="button">
          Trigger
        </button>
        <GuardFindingsFlyout open={true} onClose={onClose} triggerRef={triggerRef} />
      </>,
    );
    await screen.findByRole('region', { name: 'critical findings' });

    fireEvent.click(screen.getByTestId('guard-findings-scrim'));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Close Findings' }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(triggerRef.current);

    // Escape closes when no modal dialog is open.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(3);

    // When a modal dialog is open above the Flyout, Escape must not dismiss the Flyout.
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    try {
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(3);
    } finally {
      modal.remove();
    }
  });

  it('opens critical/high accordions by default, collapses low by default, and supports Expand/Collapse all', async () => {
    renderFlyout(<GuardFindingsFlyout open={true} onClose={() => undefined} />);
    const critSection = await screen.findByRole('region', { name: 'critical findings' });
    const lowSection = screen.getByRole('region', { name: 'low findings' });

    expect(within(critSection).getByRole('button', { name: /Critical/i }).getAttribute('aria-expanded')).toBe('true');
    expect(within(lowSection).getByRole('button', { name: /Low/i }).getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(within(lowSection).getByRole('button', { name: /Low/i }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Collapse all' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(within(critSection).getByRole('button', { name: /Critical/i }).getAttribute('aria-expanded')).toBe('false');
  });

  it('renders Guardian-toned actions, pending disabled tooltip, AI Fix with agent, ledger actions, and live fixRun', async () => {
    const onFixWithAgent = vi.fn();
    const runs: LoopRunRecord[] = [
      {
        id: 'run-1',
        loopId: 'guard',
        sessionId: 'sess-1',
        composedPrompt: 'fix',
        checkedModifierIds: [],
        findingFingerprint: 'fp-crit',
        startedAt: 1_700_000_000_000,
        status: 'running',
      },
    ];
    renderFlyout(
      <GuardFindingsFlyout
        open={true}
        onClose={() => undefined}
        runs={runs}
        onFixWithAgent={onFixWithAgent}
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: /GHSA-1 in websocket-driver/ }));

    const updateBtn = screen.getByRole('button', { name: 'Update package' });
    expect(updateBtn.getAttribute('data-tone')).toBe('fix');
    expect(updateBtn.closest('[data-tooltip]')?.getAttribute('data-tooltip')).toContain('websocket-driver');

    const pinBtn = screen.getByRole('button', { name: 'Pin package' }) as HTMLButtonElement;
    expect(pinBtn.disabled).toBe(true);
    expect(pinBtn.closest('[data-tooltip]')?.getAttribute('data-tooltip')).toContain('Pinning an override');

    const fixBtn = screen.getByRole('button', { name: 'Fix with agent' });
    expect(fixBtn.getAttribute('data-tone')).toBe('ai');
    expect(fixBtn.className).toContain('gradient-border');
    expect(fixBtn.className).toContain('gradient-border--hover');
    expect(fixBtn.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    fireEvent.click(fixBtn);
    expect(onFixWithAgent).toHaveBeenCalledTimes(1);

    expect(screen.getByText(/Agent run running/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Acknowledge' }));
    await waitFor(() => expect(setStatus).toHaveBeenCalledWith({ id: 'f-crit', status: 'acknowledged' }));
  });

  it('wires Rescan to guardSweepNow and Sweep now + config drawer to /midnite-agents onSweepFindings', async () => {
    const onSweepFindings = vi.fn().mockResolvedValue(true);
    renderFlyout(
      <GuardFindingsFlyout
        open={true}
        onClose={() => undefined}
        onSweepFindings={onSweepFindings}
      />,
    );
    await screen.findByRole('region', { name: 'critical findings' });

    // Rescan runs local deterministic scan.
    fireEvent.click(screen.getByRole('button', { name: 'Rescan' }));
    await waitFor(() => expect(guardSweepNow).toHaveBeenCalledTimes(1));

    // Sweep now uses defaults immediately (critical-high picks only f-crit).
    const sweepBtn = screen.getByRole('button', { name: 'Sweep now' });
    expect(sweepBtn.closest('[data-tooltip]')?.getAttribute('data-tooltip')).toContain('/midnite-agents');
    fireEvent.click(sweepBtn);
    await waitFor(() =>
      expect(onSweepFindings).toHaveBeenCalledWith(
        [expect.objectContaining({ id: 'f-crit' })],
        DEFAULT_GUARD_SWEEP_CONFIG,
      ),
    );

    // Gear button opens config drawer and customizes parameters.
    fireEvent.click(screen.getByRole('button', { name: 'Configure sweep' }));
    fireEvent.change(screen.getByLabelText('Sweep mode'), { target: { value: 'swarm' } });
    fireEvent.change(screen.getByLabelText('Sweep scope'), { target: { value: 'all-open' } });
    fireEvent.change(screen.getByLabelText('Subagent cap'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Auto-rotate'), { target: { value: '0' } });
    fireEvent.click(screen.getByLabelText(/Start immediately with defaults/));

    fireEvent.click(screen.getByRole('button', { name: /Sweep 2 findings now/ }));
    await waitFor(() =>
      expect(onSweepFindings).toHaveBeenLastCalledWith(
        [expect.objectContaining({ id: 'f-crit' }), expect.objectContaining({ id: 'f-low' })],
        { mode: 'swarm', scope: 'all-open', cap: 3, autoRotatePercent: 0, useDefaults: false },
      ),
    );

    // Reset restores defaults.
    fireEvent.click(screen.getByRole('button', { name: 'Configure sweep' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect((screen.getByLabelText('Sweep mode') as HTMLSelectElement).value).toBe('fleet');
    expect((screen.getByLabelText('Sweep scope') as HTMLSelectElement).value).toBe('critical-high');
  });

  it('registers Escape through host.useDismiss at popover layer, focuses Flyout on open, and restores trigger focus', () => {
    const onClose = vi.fn();
    const captured: { dismiss?: () => void } = {};
    const useDismissSpy = vi.fn((active: boolean, dismiss: () => void) => {
      captured.dismiss = active ? dismiss : undefined;
    });
    const triggerRef = createRef<HTMLButtonElement>();
    renderFlyout(
      <>
        <button ref={triggerRef} type="button">
          Trigger
        </button>
        <GuardFindingsFlyout open={true} onClose={onClose} triggerRef={triggerRef} />
      </>,
      { useDismiss: useDismissSpy },
    );

    expect(useDismissSpy).toHaveBeenCalledWith(true, expect.any(Function), { layer: 'popover' });
    expect(document.activeElement).toBe(screen.getByTestId('guard-findings-flyout'));

    captured.dismiss?.();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(triggerRef.current);
  });

  it('finishes loading calmly when bridge().vanguard is absent or list() rejects', async () => {
    window.midniteStudio = {} as unknown as typeof window.midniteStudio;
    renderFlyout(<GuardFindingsFlyout open={true} onClose={() => undefined} />);
    expect(await screen.findByText('No findings from the last sweep.')).toBeDefined();

    cleanup();
    list.mockRejectedValueOnce(new Error('IPC unavailable'));
    window.midniteStudio = {
      vanguard: { findings: { list, onChanged: () => () => undefined } },
    } as unknown as typeof window.midniteStudio;
    renderFlyout(<GuardFindingsFlyout open={true} onClose={() => undefined} />);
    expect(await screen.findByText('No findings from the last sweep.')).toBeDefined();
  });

  it('marks background #loop-form inert while GuardFindingsFlyout is open', () => {
    const guardLoop = DEFAULT_LOOPS.find((l) => l.id === 'guard')!;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderFlyout(
      <QueryClientProvider client={client}>
        <LoopTab
          loop={guardLoop}
          active={true}
          runs={[]}
          guardFindingsOpen={true}
          onCloseGuardFindings={() => undefined}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByTestId('loop-form').hasAttribute('inert')).toBe(true);
  });
});
