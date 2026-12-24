import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ANONYMOUS_ENTITLEMENTS,
  DEFAULT_REMOTE_CONFIG,
  MIDNITE_SERVER_ORIGIN,
  type Banner,
  type BannerPreset,
} from '@midnite/studio-shared';

import { useBannersStore } from '../prefs/banners-store';
import { useEntitlementsStore } from '../prefs/entitlements-store';
import { useRemoteConfigStore } from '../prefs/remote-config-store';
import { MarketingBanner, MarketingBannerSlot } from './banner';

function makeBanner(overrides: Partial<Banner> = {}): Banner {
  return {
    id: 'test-banner',
    preset: 'announcement',
    title: 'New in Midnyte',
    body: 'Remote config is live.',
    cta: { label: 'Open Sessions', href: 'midnite-studio://view?id=sessions' },
    imageUrl: `${MIDNITE_SERVER_ORIGIN}/banners/spotlight.png`,
    startsAt: '2020-01-01T00:00:00.000Z',
    endsAt: '2099-01-01T00:00:00.000Z',
    audience: { tiers: [], anonymous: true, apps: ['launcher', 'studio'] },
    priority: 10,
    dismissible: true,
    ...overrides,
  };
}

describe('MarketingBanner', () => {
  afterEach(() => {
    cleanup();
  });

  it.each<BannerPreset>(['announcement', 'feature-spotlight', 'promo', 'notice'])(
    'renders title, body, and CTA for the %s preset',
    (preset) => {
      const onCtaClick = vi.fn();
      const onDismiss = vi.fn();
      render(<MarketingBanner banner={makeBanner({ preset })} onCtaClick={onCtaClick} onDismiss={onDismiss} />);

      const aside = screen.getByTestId('marketing-banner');
      expect(aside.getAttribute('data-banner-preset')).toBe(preset);
      expect(screen.getByText('New in Midnyte')).toBeTruthy();
      expect(screen.getByText('Remote config is live.')).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: 'Open Sessions' }));
      expect(onCtaClick).toHaveBeenCalledWith('midnite-studio://view?id=sessions');

      fireEvent.click(screen.getByRole('button', { name: 'Dismiss banner' }));
      expect(onDismiss).toHaveBeenCalledWith('test-banner');
    },
  );

  it('renders an image only for feature-spotlight and omits it for notice', () => {
    const { rerender } = render(<MarketingBanner banner={makeBanner({ preset: 'feature-spotlight' })} />);
    expect(document.querySelector('img')?.getAttribute('src')).toBe(`${MIDNITE_SERVER_ORIGIN}/banners/spotlight.png`);

    rerender(<MarketingBanner banner={makeBanner({ preset: 'notice' })} />);
    expect(document.querySelector('img')).toBeNull();
  });

  it('renders the Damion wordmark accent for promo', () => {
    render(<MarketingBanner banner={makeBanner({ preset: 'promo' })} />);
    expect(screen.getByTestId('marketing-banner-wordmark').textContent).toBe('Midnyte');
  });

  it('hides the dismiss button when dismissible is false', () => {
    render(<MarketingBanner banner={makeBanner({ dismissible: false })} />);
    expect(screen.queryByRole('button', { name: 'Dismiss banner' })).toBeNull();
  });
});

describe('MarketingBannerSlot', () => {
  beforeEach(() => {
    useRemoteConfigStore.setState({ config: DEFAULT_REMOTE_CONFIG, loaded: true });
    useEntitlementsStore.setState({ entitlements: { ...ANONYMOUS_ENTITLEMENTS, features: [] }, loaded: true });
    useBannersStore.setState({ dismissed: [] });
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
  });

  it('renders nothing when remote config has no banners', () => {
    const { container } = render(<MarketingBannerSlot app="studio" />);
    expect(container.firstChild).toBeNull();
  });

  it('persists dismissal in banners store and hides the banner', () => {
    useRemoteConfigStore.setState({
      config: { ...DEFAULT_REMOTE_CONFIG, banners: [makeBanner({ id: 'spring-launch' })] },
      loaded: true,
    });
    render(<MarketingBannerSlot app="studio" />);
    expect(screen.getByTestId('marketing-banner')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss banner' }));
    expect(useBannersStore.getState().dismissed).toEqual(['spring-launch']);
    expect(screen.queryByTestId('marketing-banner')).toBeNull();
  });

  it('routes midnite-studio://view links through onNavigate and https:// links through shell.openExternal', () => {
    const onNavigate = vi.fn();
    const openExternal = vi.fn(async () => ({ ok: true }));
    Object.assign(window, { midniteStudio: { shell: { openExternal } } });

    useRemoteConfigStore.setState({
      config: {
        ...DEFAULT_REMOTE_CONFIG,
        banners: [makeBanner({ id: 'nav', cta: { label: 'Go', href: 'midnite-studio://view?id=sessions' } })],
      },
      loaded: true,
    });
    render(<MarketingBannerSlot app="studio" onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(onNavigate).toHaveBeenCalledWith('sessions');
    expect(openExternal).not.toHaveBeenCalled();

    act(() => {
      useRemoteConfigStore.setState({
        config: {
          ...DEFAULT_REMOTE_CONFIG,
          banners: [makeBanner({ id: 'ext', cta: { label: 'Docs', href: 'https://account.midnyte.studio/docs' } })],
        },
        loaded: true,
      });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Docs' }));
    expect(openExternal).toHaveBeenCalledWith({ url: 'https://account.midnyte.studio/docs' });
  });
});
