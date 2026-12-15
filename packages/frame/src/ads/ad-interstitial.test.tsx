// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AdCreative, AdsBridge, AdsShowPayload } from '@midnite/studio-shared';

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
});
