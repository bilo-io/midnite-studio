import { LuTriangleAlert, LuX } from 'react-icons/lu';

import type { Banner } from '@midnite/studio-shared/remote-config';

export type LauncherMarketingBannerProps = {
  banner: Banner;
  onDismiss: (id: string) => void;
  onCtaClick: (href: string) => void;
};

/**
 * Launcher copy of the four Phase 157 Theme D banner presets
 * (`announcement`, `feature-spotlight`, `promo`, `notice`), styled with the
 * launcher's own CSS tokens.
 */
export function LauncherMarketingBanner({ banner, onDismiss, onCtaClick }: LauncherMarketingBannerProps) {
  const { id, preset, title, body, cta, imageUrl, dismissible } = banner;

  return (
    <aside
      data-testid="launcher-marketing-banner"
      data-banner-id={id}
      data-banner-preset={preset}
      aria-label={title}
      className={`marketing-banner marketing-banner--${preset}`}
    >
      {preset === 'feature-spotlight' && imageUrl !== null ? (
        <img src={imageUrl} alt="" className="marketing-banner-image" draggable={false} />
      ) : null}

      {preset === 'promo' ? (
        <span aria-hidden="true" data-testid="launcher-marketing-banner-wordmark" className="marketing-banner-wordmark">
          Midnyte
        </span>
      ) : null}

      {preset === 'notice' ? (
        <LuTriangleAlert size={16} aria-hidden="true" className="marketing-banner-notice-icon" />
      ) : null}

      <div className="marketing-banner-copy">
        <span className="marketing-banner-title">{title}</span>
        {body ? <span className="marketing-banner-body">{body}</span> : null}
      </div>

      <div className="marketing-banner-actions">
        {cta !== null ? (
          <button
            type="button"
            className={preset === 'promo' ? 'btn btn-primary btn-compact' : 'btn btn-compact'}
            onClick={() => onCtaClick(cta.href)}
          >
            {cta.label}
          </button>
        ) : null}
        {dismissible ? (
          <button type="button" className="btn btn-icon" aria-label="Dismiss banner" onClick={() => onDismiss(id)}>
            <LuX size={14} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </aside>
  );
}
