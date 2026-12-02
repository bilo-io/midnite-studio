// vitest/jsdom: the switch's states and the requests it sends — no browser capability needed.
import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useUiStore } from '../store/ui-store';
import { localForgeRepoUrl, MirrorOnPushSection } from './mirror-on-push';

const origin = { name: 'origin', fetchUrl: 'https://github.com/me/thing.git', pushUrl: '', forge: { kind: 'github', host: 'github.com', owner: 'me', repo: 'thing' } };

function install(opts: { enabled?: boolean; forge?: 'running' | 'stopped' } = {}) {
  let enabled = opts.enabled ?? false;
  const mirrorPushSet = vi.fn(async (req: { enabled: boolean }) => {
    enabled = req.enabled;
    return { ok: true as const, value: undefined };
  });
  const forge = opts.forge === 'stopped' ? { state: 'stopped' } : { state: 'running', url: 'http://127.0.0.1:3000/', port: 3000, version: '15', owned: true };
  (window as unknown as { midniteStudio: unknown }).midniteStudio = {
    remotes: {
      list: async () => [origin],
      mirrorPushStatus: async () => ({ remote: 'origin', enabled, mirrorUrl: enabled ? 'http://127.0.0.1:3000/me/thing.git' : null, pushUrls: [], fetchUrl: origin.fetchUrl }),
      mirrorPushSet,
    },
    forgeHost: { status: async () => ({ ok: true, value: { forge } }) },
  };
  return { mirrorPushSet };
}

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;

beforeEach(() => useUiStore.setState({ selectedRepoId: 'repo:1' }));
afterEach(() => {
  cleanup();
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
});

describe('MirrorOnPushSection', () => {
  it('builds the local forge copy URL the import creates', () => {
    expect(localForgeRepoUrl('http://127.0.0.1:3000/', 'me', 'thing')).toBe('http://127.0.0.1:3000/me/thing.git');
  });

  it('enables with the local forge copy of origin, then disables', async () => {
    const { mirrorPushSet } = install();
    render(<MirrorOnPushSection />, { wrapper });
    const box = (await screen.findByRole('checkbox', { name: /Mirror on push/ })) as HTMLInputElement;
    await waitFor(() => expect(box.disabled).toBe(false));
    await act(async () => fireEvent.click(box));
    expect(mirrorPushSet).toHaveBeenCalledWith({ repoId: 'repo:1', enabled: true, mirrorUrl: 'http://127.0.0.1:3000/me/thing.git' });
    expect(await screen.findByText(/Also pushing to/)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('checkbox', { name: /Mirror on push/ })));
    expect(mirrorPushSet).toHaveBeenLastCalledWith({ repoId: 'repo:1', enabled: false });
  });

  it('cannot enable while the local forge is stopped, and says why', async () => {
    install({ forge: 'stopped' });
    render(<MirrorOnPushSection />, { wrapper });
    const box = (await screen.findByRole('checkbox', { name: /Mirror on push/ })) as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect(await screen.findByText(/Start the local forge/)).toBeTruthy();
  });

  it('shows nothing with no repository selected', () => {
    install();
    useUiStore.setState({ selectedRepoId: null });
    render(<MirrorOnPushSection />, { wrapper });
    expect(screen.queryByTestId('mirror-on-push')).toBeNull();
  });
});
