// vitest/jsdom: what the standalone app's one view is made of. The run panel's own behaviour is in run-panel.test.tsx.
import { useVanguardUi } from '@midnite/studio-feature-vanguard/renderer';
import { FrameChromeProvider } from '@midnite/studio-frame';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { VANGUARD_CHROME } from '../compose/vanguard-chrome';
import { VanguardHome } from './vanguard-home';

const mounts = vi.fn();
vi.mock('./run-panel', async () => {
  const { useEffect } = await import('react');
  return {
    RunPanel: () => {
      useEffect(() => void mounts(), []);
      return <section aria-label="Live action output" />;
    },
  };
});

beforeEach(() => {
  mounts.mockClear();
  useVanguardUi.getState().setTab('overview');
});
afterEach(cleanup);

it('calls its Overview "Dashboard", and keeps one live output panel across the tabs', async () => {
  render(
    <FrameChromeProvider chrome={VANGUARD_CHROME}>
      <VanguardHome />
    </FrameChromeProvider>,
  );
  expect(await screen.findByRole('tab', { name: 'Dashboard' })).toBeDefined();
  expect(screen.queryByRole('tab', { name: 'Overview' })).toBeNull();
  expect(screen.getByTestId('guardian-overview')).toBeDefined();
  expect(screen.getByRole('region', { name: 'Live action output' })).toBeDefined();
  fireEvent.click(screen.getByRole('tab', { name: 'Findings' }));
  expect(screen.queryByTestId('guardian-overview')).toBeNull();
  expect(screen.getByRole('region', { name: 'Live action output' })).toBeDefined();
  expect(mounts).toHaveBeenCalledTimes(1);
});
