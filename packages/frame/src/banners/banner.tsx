import { useCallback } from 'react';
import { LuTriangleAlert, LuX } from 'react-icons/lu';

import { selectBanner, type Banner, type BannerApp } from '@midnite/studio-shared';

import { bridge } from '../bridge';
import { useBannersStore, useDismissedBanners } from '../prefs/banners-store';
import { useEntitlements } from '../prefs/entitlements-store';
import { useRemoteConfig } from '../prefs/remote-config-store';

export type MarketingBannerProps = {
  banner: Banner;
  onDismiss?: (id: string) => void;
  onCtaClick?: (href: string) => void;
};

/**
 * Renders one marketing banner in one of the four Phase 157 Theme D presets
 * (`announcement`, `feature-spotlight`, `promo`, `notice`) using existing design
 * tokens.
 */
export function MarketingBanner({ banner, onDismiss, onCtaClick }: MarketingBannerProps) {
  const { id, preset, title, body, cta, imageUrl, dismissible } = banner;

  const containerClass = (() => {
    switch (preset) {
      case 'announcement':
        return 'max-h-[72px] border-b border-border border-l-4 border-l-primary bg-card text-card-foreground';
      case 'feature-spotlight':
        return 'max-h-[120px] border-b border-border bg-card text-card-foreground';
      case 'promo':
        return 'max-h-[72px] border-b border-primary/30 bg-gradient-to-r from-primary/15 via-accent/40 to-primary/10 text-foreground';
      case 'notice':
        return 'max-h-[72px] border-b border-amber-500/30 bg-amber-500/10 text-foreground';
    }
  })();

  const ctaClass =
    preset === 'promo'
      ? 'shrink-0 rounded-md bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90'
      : 'shrink-0 rounded-md border border-border bg-background/80 px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent';

  return (
    <aside
      data-testid="marketing-banner"
      data-banner-id={id}
      data-banner-preset={preset}
      aria-label={title}
      className={`flex w-full shrink-0 items-center gap-3 overflow-hidden px-4 py-2 ${containerClass}`}
    >
      {preset === 'feature-spotlight' && imageUrl !== null ? (
        <img
          src={imageUrl}
          alt=""
          className="h-16 w-24 shrink-0 rounded border border-border/60 object-cover"
          draggable={false}
        />
      ) : null}

      {preset === 'promo' ? (
        <span
          aria-hidden="true"
          data-testid="marketing-banner-wordmark"
          className="font-brand shrink-0 text-lg leading-none tracking-wide text-primary"
          style={{ fontFamily: 'var(--font-brand)' }}
        >
          Midnyte
        </span>
      ) : null}

      {preset === 'notice' ? (
        <LuTriangleAlert aria-hidden="true" className="h-4 w-4 shrink-0 text-amber-500" />
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col justify-center">
        <span className="truncate text-xs font-semibold leading-tight">{title}</span>
        {body ? (
          <span
            className={
              preset === 'feature-spotlight'
                ? 'line-clamp-2 text-xs text-muted-foreground'
                : 'truncate text-xs text-muted-foreground'
            }
          >
            {body}
          </span>
        ) : null}
      </div>

      {cta !== null ? (
        <button
          type="button"
          className={ctaClass}
          onClick={() => onCtaClick?.(cta.href)}
        >
          {cta.label}
        </button>
      ) : null}

      {dismissible ? (
        <button
          type="button"
          aria-label="Dismiss banner"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          onClick={() => onDismiss?.(id)}
        >
          <LuX aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </aside>
  );
}

export type MarketingBannerSlotProps = {
  app: BannerApp;
  onNavigate?: (view: string) => void;
  onOpenHref?: (href: string) => void;
};

function defaultOpenHref(href: string, onNavigate?: (view: string) => void): void {
  if (href.startsWith('midnite-studio://')) {
    try {
      const url = new URL(href);
      if (url.hostname === 'view') {
        const id = url.searchParams.get('id');
        if (id && onNavigate) {
          onNavigate(id);
          return;
        }
      }
    } catch {
      return;
    }
    return;
  }
  void bridge()?.shell.openExternal({ url: href });
}

/**
 * Selects and renders the active marketing banner for `app`, persisting
 * dismissals in suite prefs (`banners.dismissed`) and routing `https://` and
 * `midnite-studio://` CTAs.
 */
export function MarketingBannerSlot({ app, onNavigate, onOpenHref }: MarketingBannerSlotProps) {
  const config = useRemoteConfig();
  const entitlements = useEntitlements();
  const dismissedIds = useDismissedBanners();
  const dismiss = useBannersStore((state) => state.dismiss);

  const banner = selectBanner(config.banners, {
    now: new Date(),
    app,
    entitlements,
    dismissedIds,
  });

  const handleCtaClick = useCallback(
    (href: string) => {
      if (onOpenHref) {
        onOpenHref(href);
        return;
      }
      defaultOpenHref(href, onNavigate);
    },
    [onNavigate, onOpenHref],
  );

  if (banner === null) return null;

  return <MarketingBanner banner={banner} onDismiss={dismiss} onCtaClick={handleCtaClick} />;
}
