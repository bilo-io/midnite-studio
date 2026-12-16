// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Banner, BannerPreset } from '@midnite/studio-shared/remote-config';
import { MIDNITE_SERVER_ORIGIN } from '@midnite/studio-shared/server-origin';

import { LauncherMarketingBanner } from './marketing-banner';

function makeBanner(overrides: Partial<Banner> = {}): Banner {
  return {
    id: 'launcher-banner',
    preset: 'announcement',
    title: 'Midnyte Launcher 1.0',
    body: 'Install every app in one place.',
    cta: { label: 'Open Studio', href: 'midnite-studio://view?id=sessions' },
    imageUrl: `${MIDNITE_SERVER_ORIGIN}/banners/launcher.png`,
    startsAt: '2020-01-01T00:00:00.000Z',
    endsAt: '2099-01-01T00:00:00.000Z',
    audience: { tiers: [], anonymous: true, apps: ['launcher'] },
    priority: 10,
    dismissible: true,
    ...overrides,
  };
}

describe('LauncherMarketingBanner', () => {
  afterEach(() => {
    cleanup();
  });

  it.each<BannerPreset>(['announcement', 'feature-spotlight', 'promo', 'notice'])(
    'renders title, body, CTA, and dismiss for %s preset',
    (preset) => {
      const onDismiss = vi.fn();
      const onCtaClick = vi.fn();
      render(<LauncherMarketingBanner banner={makeBanner({ preset })} onDismiss={onDismiss} onCtaClick={onCtaClick} />);

      expect(screen.getByTestId('launcher-marketing-banner').getAttribute('data-banner-preset')).toBe(preset);
      expect(screen.getByText('Midnyte Launcher 1.0')).toBeTruthy();
      expect(screen.getByText('Install every app in one place.')).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: 'Open Studio' }));
      expect(onCtaClick).toHaveBeenCalledWith('midnite-studio://view?id=sessions');

      fireEvent.click(screen.getByRole('button', { name: 'Dismiss banner' }));
      expect(onDismiss).toHaveBeenCalledWith('launcher-banner');
    },
  );

  it('renders an image only for feature-spotlight and omits it for notice', () => {
    const { rerender } = render(
      <LauncherMarketingBanner banner={makeBanner({ preset: 'feature-spotlight' })} onDismiss={vi.fn()} onCtaClick={vi.fn()} />,
    );
    expect(document.querySelector('img')?.getAttribute('src')).toBe(`${MIDNITE_SERVER_ORIGIN}/banners/launcher.png`);

    rerender(<LauncherMarketingBanner banner={makeBanner({ preset: 'notice' })} onDismiss={vi.fn()} onCtaClick={vi.fn()} />);
    expect(document.querySelector('img')).toBeNull();
  });
});
