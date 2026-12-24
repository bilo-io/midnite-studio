// vitest/jsdom: the header's controls and the action styles over a mock bridge — no real browser needed.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createFrameChrome, FrameChromeProvider, type FrameChrome } from '@midnite/studio-frame';
import { PAGE_WINDOW_ROLES, RemediationActionIdSchema, type SensorStatus } from '@midnite/studio-shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ACTION_STYLE, TONE_CLASS } from './action-style';
import { GuardianHeader } from './page-header';

const sensor = (over: Partial<SensorStatus>): SensorStatus => ({
  id: 's',
  label: 'S',
  description: 'd',
  state: 'idle',
  enabled: true,
  lastRunAt: null,
  lastDurationMs: null,
  lastFindings: 0,
  ...over,
});

const runSensor = vi.fn();
const sensors = vi.fn();

beforeEach(() => {
  runSensor.mockReset().mockResolvedValue({ ok: true });
  sensors.mockReset().mockResolvedValue({
    active: true,
    sensors: [
      sensor({ id: 'integrity' }),
      sensor({ id: 'network', state: 'error' }),
      sensor({ id: 'off', enabled: false, state: 'disabled' }),
    ],
  });
  window.midniteStudio = {
    vanguard: {
      sensors,
      runSensor,
      settings: vi.fn().mockResolvedValue({ sensors: {}, autoPauseSeverities: ['critical'] }),
      onChanged: () => () => undefined,
    },
  } as unknown as typeof window.midniteStudio;
});

afterEach(() => {
  cleanup();
  window.midniteStudio = undefined;
});

function renderHeader(overrides: Partial<FrameChrome> = {}): void {
  const kit = createFrameChrome(overrides);
  render(
    <FrameChromeProvider chrome={kit.chrome}>
      <GuardianHeader />
    </FrameChromeProvider>,
  );
}

const scanButton = (): HTMLButtonElement => screen.getByRole('button', { name: 'Scan now' }) as HTMLButtonElement;

describe('the Guardian header', () => {
  it('runs every switched-on sensor once and leaves a disabled one alone', async () => {
    renderHeader();
    await waitFor(() => expect(scanButton().disabled).toBe(false));
    fireEvent.click(scanButton());
    await waitFor(() => expect(screen.getByText('Scan finished.')).toBeDefined());
    expect(runSensor.mock.calls.map(([req]) => req.id)).toEqual(['integrity', 'network']);
  });

  it('shows a running state until the sensors have finished', async () => {
    let finish: (value: { ok: true }) => void = () => undefined;
    runSensor.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    sensors.mockResolvedValue({ active: true, sensors: [sensor({ id: 'integrity' })] });
    renderHeader();
    await waitFor(() => expect(scanButton().disabled).toBe(false));
    fireEvent.click(scanButton());
    const running = screen.getByRole('button', { name: 'Scanning…' }) as HTMLButtonElement;
    expect(running.disabled).toBe(true);
    finish({ ok: true });
    await waitFor(() => expect(scanButton().disabled).toBe(false));
  });

  it('says why it cannot scan when no sensor is running', async () => {
    sensors.mockResolvedValue({ active: false, sensors: [sensor({ enabled: false, state: 'disabled' })] });
    renderHeader();
    await waitFor(() => expect(scanButton().title).toContain('No sensor is running'));
    expect(scanButton().disabled).toBe(true);
  });

  it('draws the host’s detach mark for the vanguard role, and nothing extra where there is none', () => {
    renderHeader({ PageDetachMark: ({ role }) => <button type="button">detach {role}</button> });
    expect(screen.getByRole('button', { name: 'detach vanguard' })).toBeDefined();
    expect(PAGE_WINDOW_ROLES as readonly string[]).toContain('vanguard');
  });

  it('opens the Guardian settings in a dialog', async () => {
    renderHeader();
    fireEvent.click(screen.getByRole('button', { name: 'Guardian settings' }));
    expect(screen.getByRole('dialog', { name: 'Guardian settings' })).toBeDefined();
  });
});

describe('action styles', () => {
  it('gives every remediation action and ledger action a tone and an icon', () => {
    for (const id of [...RemediationActionIdSchema.options, 'acknowledge', 'resolve', 'reopen'] as const) {
      expect(TONE_CLASS[ACTION_STYLE[id].tone], id).toBeDefined();
      expect(ACTION_STYLE[id].icon, id).toBeTypeOf('function');
    }
  });

  it('marks what stops or removes things as destructive, and updates as fixes', () => {
    expect(ACTION_STYLE['kill-process-group'].tone).toBe('destructive');
    expect(ACTION_STYLE['update-package'].tone).toBe('fix');
    expect(ACTION_STYLE['quarantine-file'].tone).toBe('protective');
    expect(ACTION_STYLE.mute.tone).toBe('neutral');
  });
});
