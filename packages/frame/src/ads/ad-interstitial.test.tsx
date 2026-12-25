// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AdCreative, AdsBridge, AdsShowPayload } from '@midnite/studio-shared';

import { useUpgradeGateStore } from '../upgrade/upgrade-gate';
import { AdInterstitial, AdInterstitialHost } from './ad-interstitial';

const sampleCreative: AdCreative = {
  id: 'pro-launch',
  title: 'Unlock Midnite Pro',
  body: 'Councils, cloud sync, and an ad-free workspace.',
  imageUrl: '/ads/pro.png',
  cta: { label: 'Learn more', href: 'https://account.midnyte.studio/pro' },
  weight: 100,
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('AdInterstitial', () => {
  it('shows "Skip in Ns" countdown, blocks Escape until 0, then enables Skip and Escape', () => {
    vi.useFakeTimers();
    const onSkip = vi.fn();

    render(
      <AdInterstitial
        creative={sampleCreative}
        skipAfterSeconds={3}
        onSkip={onSkip}
      />,
    );

    const skipButton = screen.getByTestId('ad-interstitial-skip') as HTMLButtonElement;
    expect(skipButton.disabled).toBe(true);
    expect(skipButton.textContent).toBe('Skip in 3s');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onSkip).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(skipButton.textContent).toBe('Skip in 2s');
    expect(skipButton.disabled).toBe(true);

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(skipButton.textContent).toBe('Skip');
    expect(skipButton.disabled).toBe(false);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onSkip).toHaveBeenCalledTimes(1);

    fireEvent.click(skipButton);
    expect(onSkip).toHaveBeenCalledTimes(2);
  });

  it('invokes onOpenUpgrade and dismisses when clicking "Go ad-free with Pro"', () => {
    const onSkip = vi.fn();
    const onOpenUpgrade = vi.fn();

    render(
      <AdInterstitial
        creative={sampleCreative}
        skipAfterSeconds={5}
        onSkip={onSkip}
        onOpenUpgrade={onOpenUpgrade}
      />,
    );

    fireEvent.click(screen.getByTestId('ad-interstitial-pro-link'));
    expect(onOpenUpgrade).toHaveBeenCalledTimes(1);
    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});

describe('AdInterstitialHost', () => {
  it('renders on ads:show and notifies ads.dismissed on skip', () => {
    let listener: ((payload: AdsShowPayload) => void) | null = null;
    const dismissed = vi.fn(async () => undefined);
    const api: AdsBridge = {
      onShow: (fn) => {
        listener = fn;
        return () => {
          listener = null;
        };
      },
      dismissed,
      reportActivity: async () => undefined,
      setGateOpen: async () => undefined,
    };

    render(<AdInterstitialHost api={api} />);
    expect(screen.queryByTestId('ad-interstitial')).toBeNull();

    act(() => {
      listener?.({ creative: sampleCreative, skipAfterSeconds: 0 });
    });

    expect(screen.getByTestId('ad-interstitial')).toBeTruthy();
    fireEvent.click(screen.getByTestId('ad-interstitial-skip'));
    expect(dismissed).toHaveBeenCalledWith('pro-launch');
    expect(screen.queryByTestId('ad-interstitial')).toBeNull();
  });

  const spyBridge = () => {
    const reportActivity = vi.fn(async () => undefined);
    const setGateOpen = vi.fn(async () => undefined);
    let listener: ((payload: AdsShowPayload) => void) | null = null;
    const api: AdsBridge = {
      onShow: (fn) => {
        listener = fn;
        return () => undefined;
      },
      dismissed: async () => undefined,
      reportActivity,
      setGateOpen,
    };
    return { api, reportActivity, setGateOpen, show: () => listener?.({ creative: sampleCreative, skipAfterSeconds: 0 }) };
  };

  it('tells main while a modal or the upgrade gate is open', () => {
    const { api, setGateOpen } = spyBridge();
    const view = render(<AdInterstitialHost api={api} />);
    expect(setGateOpen).toHaveBeenLastCalledWith(false);

    view.rerender(<AdInterstitialHost api={api} blocked />);
    expect(setGateOpen).toHaveBeenLastCalledWith(true);
    view.rerender(<AdInterstitialHost api={api} />);
    expect(setGateOpen).toHaveBeenLastCalledWith(false);

    act(() => useUpgradeGateStore.getState().open({ key: 'ads', minTier: 'pro' }));
    expect(setGateOpen).toHaveBeenLastCalledWith(true);
    act(() => useUpgradeGateStore.getState().close());
    expect(setGateOpen).toHaveBeenLastCalledWith(false);
  });

  it('reports a key in an xterm as terminal activity, even when the terminal stops propagation', () => {
    const { api, reportActivity } = spyBridge();
    render(<AdInterstitialHost api={api} />);
    const xterm = document.createElement('div');
    xterm.className = 'xterm';
    const input = document.createElement('textarea');
    input.addEventListener('keydown', (event) => event.stopPropagation());
    xterm.appendChild(input);
    document.body.appendChild(xterm);

    fireEvent.keyDown(input, { key: 'l' });
    expect(reportActivity).toHaveBeenCalledWith('terminal');
    fireEvent.keyDown(document.body, { key: 'l' });
    expect(reportActivity).toHaveBeenCalledWith('window');
    xterm.remove();
  });

  it('opens the ad-free upgrade gate from "Go ad-free with Pro"', () => {
    const { api, show } = spyBridge();
    render(<AdInterstitialHost api={api} />);
    act(() => show());
    fireEvent.click(screen.getByTestId('ad-interstitial-pro-link'));
    expect(useUpgradeGateStore.getState().active).toMatchObject({ key: 'ads', minTier: 'pro' });
    useUpgradeGateStore.getState().close();
  });
});
