import type { Banner } from '@midnite/studio-shared/remote-config';

/**
 * An admin-app copy of the four banner presets (Phase 157 Theme D), close enough
 * to judge copy length and tone. It deliberately shares no UI code with the
 * desktop frame's `MarketingBanner`: the admin app imports `shared` and nothing
 * else in the workspace. Styles are `.bp-*` in globals.css.
 */
export function BannerPreview({ banner }: { banner: Banner }) {
  const { preset, title, body, cta, imageUrl, dismissible } = banner;
  return (
    <aside className={`bp bp-${preset}`} aria-label={`Preview: ${title}`} data-preset={preset}>
      {preset === 'feature-spotlight' && imageUrl ? <img className="bp-image" src={imageUrl} alt="" /> : null}
      {preset === 'promo' ? <span className="bp-wordmark" aria-hidden="true">Midnyte</span> : null}
      {preset === 'notice' ? <span className="bp-icon" aria-hidden="true">⚠</span> : null}
      <div className="bp-text">
        <span className="bp-title">{title}</span>
        {body ? <span className={preset === 'feature-spotlight' ? 'bp-body bp-body-2' : 'bp-body'}>{body}</span> : null}
      </div>
      {cta ? <span className={preset === 'promo' ? 'bp-cta bp-cta-solid' : 'bp-cta'}>{cta.label}</span> : null}
      {dismissible ? <span className="bp-close" aria-hidden="true">×</span> : null}
    </aside>
  );
}
