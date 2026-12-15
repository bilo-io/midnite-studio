import { useCallback, useEffect, useState } from 'react';

import {
  MIDNITE_SERVER_ORIGIN,
  type AdCreative,
  type AdsBridge,
  type AdsShowPayload,
} from '@midnite/studio-shared';

import { bridge } from '../bridge';

/**
 * Phase 157 Theme E — Full-screen house-ad interstitial overlay.
 *
 * Shown to eligible free/anonymous users in Studio and suite apps (never in
 * the launcher) when main's `AdCadenceService` pushes `ads:show`.
 */

export interface AdInterstitialProps {
  creative: AdCreative;
  skipAfterSeconds: number;
  onSkip: () => void;
  onOpenUpgrade?: () => void;
  onCtaClick?: (href: string) => void;
}

export function resolveAdImageUrl(imageUrl: string): string {
  if (imageUrl.startsWith('/')) {
    return `${MIDNITE_SERVER_ORIGIN}${imageUrl}`;
  }
  return imageUrl;
}

export function AdInterstitial({
  creative,
  skipAfterSeconds,
  onSkip,
  onOpenUpgrade,
  onCtaClick,
}: AdInterstitialProps) {
  const [remaining, setRemaining] = useState(() => Math.max(0, Math.floor(skipAfterSeconds)));

  useEffect(() => {
    setRemaining(Math.max(0, Math.floor(skipAfterSeconds)));
  }, [creative.id, skipAfterSeconds]);

  useEffect(() => {
    if (remaining <= 0) return;
    const id = setInterval(() => {
      setRemaining((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [remaining]);

  const canSkip = remaining <= 0;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (canSkip) onSkip();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [canSkip, onSkip]);

  const handleCta = () => {
    if (onCtaClick) {
      onCtaClick(creative.cta.href);
      return;
    }
    const openExternal = bridge()?.shell?.openExternal;
    if (openExternal) {
      void openExternal({ url: creative.cta.href }).catch(() => undefined);
    } else {
      window.open(creative.cta.href, '_blank', 'noopener,noreferrer');
    }
  };

  const handleGoAdFree = () => {
    if (onOpenUpgrade) {
      onOpenUpgrade();
    } else {
      void bridge()
        ?.billing?.checkout({ planId: 'pro' })
        .catch(() => undefined);
    }
    onSkip();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={creative.title}
      data-testid="ad-interstitial"
      className="fixed inset-0 z-dialog flex items-center justify-center bg-background/85 backdrop-blur-sm p-6"
    >
      <div className="relative flex w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-2xl">
        <div className="flex items-center justify-between border-b border-border/60 px-4 py-2.5 text-xs text-muted-foreground">
          <span>Midnite Studio</span>
          <button
            type="button"
            disabled={!canSkip}
            onClick={onSkip}
            data-testid="ad-interstitial-skip"
            className="rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            {canSkip ? 'Skip' : `Skip in ${remaining}s`}
          </button>
        </div>

        <div className="bg-muted/40">
          <img
            src={resolveAdImageUrl(creative.imageUrl)}
            alt={creative.title}
            className="h-48 w-full object-cover"
          />
        </div>

        <div className="flex flex-col gap-3 p-5">
          <h2 className="text-lg font-semibold leading-snug text-foreground">{creative.title}</h2>
          {creative.body ? (
            <p className="text-sm leading-relaxed text-muted-foreground">{creative.body}</p>
          ) : null}

          <div className="mt-2 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleCta}
              data-testid="ad-interstitial-cta"
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              {creative.cta.label}
            </button>

            <button
              type="button"
              onClick={handleGoAdFree}
              data-testid="ad-interstitial-pro-link"
              className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Go ad-free with Pro
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export interface AdInterstitialHostProps {
  api?: AdsBridge;
  onOpenUpgrade?: () => void;
}

/** Mounted once at the app root: listens for `ads:show` pushes from main and reports throttled window activity. */
export function AdInterstitialHost({ api = bridge()?.ads, onOpenUpgrade }: AdInterstitialHostProps) {
  const [payload, setPayload] = useState<AdsShowPayload | null>(null);

  useEffect(() => {
    if (!api) return;
    return api.onShow((next) => setPayload(next));
  }, [api]);

  useEffect(() => {
    if (!api) return;
    let lastReportedAt = 0;
    const onActivity = () => {
      const now = Date.now();
      if (now - lastReportedAt < 15_000) return;
      lastReportedAt = now;
      void api.reportActivity('window').catch(() => undefined);
    };
    window.addEventListener('keydown', onActivity, { passive: true });
    window.addEventListener('pointerdown', onActivity, { passive: true });
    return () => {
      window.removeEventListener('keydown', onActivity);
      window.removeEventListener('pointerdown', onActivity);
    };
  }, [api]);

  const handleSkip = useCallback(() => {
    setPayload((current) => {
      if (current) {
        void api?.dismissed(current.creative.id).catch(() => undefined);
      }
      return null;
    });
  }, [api]);

  if (!payload) return null;
  return (
    <AdInterstitial
      creative={payload.creative}
      skipAfterSeconds={payload.skipAfterSeconds}
      onSkip={handleSkip}
      onOpenUpgrade={onOpenUpgrade}
    />
  );
}
