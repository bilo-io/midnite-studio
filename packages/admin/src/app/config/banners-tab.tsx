'use client';

import { PLAN_IDS, type PlanId } from '@midnite/studio-shared/account';
import type { RemoteConfigDraft } from '@midnite/studio-shared/admin-config';
import { BANNER_APPS, BANNER_PRESETS, type Banner, type BannerApp, type BannerPreset } from '@midnite/studio-shared/remote-config';
import { useState } from 'react';

import { BannerPreview } from './banner-preview';
import { errorsUnder, newBanner, removeAt, replaceAt } from './editor-model';
import { FieldError } from './field-error';
import { ImageField, UtcDateTime } from './fields';

const toggle = <T,>(list: readonly T[], item: T, on: boolean): T[] => (on ? [...new Set([...list, item])] : list.filter((x) => x !== item));

function status(banner: Banner, now: number): string {
  const start = Date.parse(banner.startsAt);
  const end = Date.parse(banner.endsAt);
  if (now < start) return 'scheduled';
  if (now >= end) return 'ended';
  return 'live';
}

/** The banner list, one banner's form and its live preview. */
export function BannersTab({ draft, onChange, errors }: { draft: RemoteConfigDraft; onChange: (d: RemoteConfigDraft) => void; errors: Record<string, string> }) {
  const [selected, setSelected] = useState(0);
  const banners = draft.banners;
  const index = Math.min(selected, banners.length - 1);
  const banner = index >= 0 ? banners[index] : undefined;
  const now = Date.now();

  const set = (next: Banner[]) => onChange({ ...draft, banners: next });
  const update = (patch: Partial<Banner>) => banner && set(replaceAt(banners, index, { ...banner, ...patch }));

  return (
    <div className="split">
      <div className="stack">
        <table>
          <thead><tr><th>Banner</th><th>Preset</th><th>Status</th></tr></thead>
          <tbody>
            {banners.map((b, i) => (
              <tr key={`${b.id}-${i}`} className={i === index ? 'selected' : ''} onClick={() => setSelected(i)}>
                <td>
                  <button type="button" className="link" onClick={() => setSelected(i)}>{b.title || '(untitled)'}</button>
                  {Object.keys(errorsUnder(errors, String(i))).length > 0 ? <span className="badge danger">!</span> : null}
                </td>
                <td>{b.preset}</td>
                <td>{status(b, now)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {banners.length === 0 ? <p className="muted">No banners. Apps show none.</p> : null}
        <button
          type="button"
          onClick={() => {
            set([...banners, newBanner(new Date())]);
            setSelected(banners.length);
          }}
        >
          Add banner
        </button>
      </div>

      {banner ? (
        <BannerForm
          key={`${index}-${banner.id}`}
          banner={banner}
          errors={errorsUnder(errors, String(index))}
          onChange={update}
          onRemove={() => {
            if (!window.confirm(`Remove banner “${banner.title}”?`)) return;
            set(removeAt(banners, index));
            setSelected(Math.max(0, index - 1));
          }}
        />
      ) : null}
    </div>
  );
}

function BannerForm({ banner, errors, onChange, onRemove }: { banner: Banner; errors: Record<string, string>; onChange: (p: Partial<Banner>) => void; onRemove: () => void }) {
  return (
    <div className="stack">
      <h2>Preview</h2>
      <BannerPreview banner={banner} />
      <h2>Banner</h2>
      <div className="row">
        <label>
          Id
          <input value={banner.id} onChange={(e) => onChange({ id: e.target.value })} />
          <FieldError message={errors.id} />
        </label>
        <label>
          Preset
          <select value={banner.preset} onChange={(e) => onChange({ preset: e.target.value as BannerPreset })}>
            {BANNER_PRESETS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label>
          Priority
          <input type="number" value={banner.priority} onChange={(e) => onChange({ priority: Number(e.target.value) })} />
          <FieldError message={errors.priority} />
        </label>
      </div>
      <label>
        Title ({banner.title.length}/60)
        <input value={banner.title} maxLength={60} onChange={(e) => onChange({ title: e.target.value })} />
        <FieldError message={errors.title} />
      </label>
      <label>
        Body ({banner.body.length}/140)
        <textarea rows={2} value={banner.body} maxLength={140} onChange={(e) => onChange({ body: e.target.value })} />
        <FieldError message={errors.body} />
      </label>
      <div className="row">
        <label className="inline">
          <input type="checkbox" checked={banner.cta !== null} onChange={(e) => onChange({ cta: e.target.checked ? { label: 'Learn more', href: 'https://midnyte.studio' } : null })} />
          Call to action
        </label>
        {banner.cta ? (
          <>
            <label>
              Label
              <input value={banner.cta.label} maxLength={24} onChange={(e) => onChange({ cta: { ...banner.cta!, label: e.target.value } })} />
              <FieldError message={errors['cta.label']} />
            </label>
            <label className="grow">
              Link (https:// or midnite-studio://)
              <input value={banner.cta.href} onChange={(e) => onChange({ cta: { ...banner.cta!, href: e.target.value } })} />
              <FieldError message={errors['cta.href']} />
            </label>
          </>
        ) : null}
      </div>
      <ImageField
        label="Image (feature-spotlight shows it)"
        value={banner.imageUrl}
        nullable
        error={errors.imageUrl}
        onChange={(imageUrl) => onChange({ imageUrl })}
      />
      <div className="row">
        <UtcDateTime label="Starts" value={banner.startsAt} error={errors.startsAt} onChange={(startsAt) => onChange({ startsAt })} />
        <UtcDateTime label="Ends" value={banner.endsAt} error={errors.endsAt} onChange={(endsAt) => onChange({ endsAt })} />
      </div>
      <fieldset>
        <legend>Audience</legend>
        <div className="row">
          {BANNER_APPS.map((app: BannerApp) => (
            <label key={app} className="inline">
              <input type="checkbox" checked={banner.audience.apps.includes(app)} onChange={(e) => onChange({ audience: { ...banner.audience, apps: toggle(banner.audience.apps, app, e.target.checked) } })} />
              {app}
            </label>
          ))}
          <span className="muted">·</span>
          {PLAN_IDS.map((tier: PlanId) => (
            <label key={tier} className="inline">
              <input type="checkbox" checked={banner.audience.tiers.includes(tier)} onChange={(e) => onChange({ audience: { ...banner.audience, tiers: toggle(banner.audience.tiers, tier, e.target.checked) } })} />
              {tier}
            </label>
          ))}
          <label className="inline">
            <input type="checkbox" checked={banner.audience.anonymous} onChange={(e) => onChange({ audience: { ...banner.audience, anonymous: e.target.checked } })} />
            signed-out users
          </label>
        </div>
        <span className="muted small">No plan ticked means every plan. An app left unticked never shows the banner.</span>
        <FieldError message={errors['audience.apps'] ?? errors['audience.tiers']} />
      </fieldset>
      <div className="row">
        <label className="inline">
          <input type="checkbox" checked={banner.dismissible} onChange={(e) => onChange({ dismissible: e.target.checked })} />
          Dismissible (✕ hides it for good)
        </label>
        <span className="spacer" />
        <button type="button" className="danger" onClick={onRemove}>Remove banner</button>
      </div>
    </div>
  );
}
