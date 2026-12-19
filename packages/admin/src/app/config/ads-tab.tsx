'use client';

import type { RemoteConfigDraft } from '@midnite/studio-shared/admin-config';
import type { AdCadence, AdCreative } from '@midnite/studio-shared/remote-config';

import { errorsUnder, newCreative, removeAt, replaceAt, weightShare } from './editor-model';
import { FieldError } from './field-error';
import { ImageField } from './fields';

type NumberKey = 'everyActiveMinutes' | 'maxPerDay' | 'skipAfterSeconds' | 'graceFirstSessionMinutes';

const CADENCE: { key: NumberKey; label: string; hint: string }[] = [
  { key: 'everyActiveMinutes', label: 'Every N active minutes', hint: '5–240' },
  { key: 'maxPerDay', label: 'At most M a day', hint: '0–20' },
  { key: 'skipAfterSeconds', label: 'Skippable after S seconds', hint: '0–30' },
  { key: 'graceFirstSessionMinutes', label: 'Grace on first session (minutes)', hint: '0–120' },
];

/** House-ad cadence and creatives. Paid users never see an advert, whatever is set here. */
export function AdsTab({ draft, onChange, errors }: { draft: RemoteConfigDraft; onChange: (d: RemoteConfigDraft) => void; errors: Record<string, string> }) {
  const ads = draft.ads;
  const set = (patch: Partial<AdCadence>) => onChange({ ...draft, ads: { ...ads, ...patch } });
  const setCreative = (i: number, patch: Partial<AdCreative>) => set({ creatives: replaceAt(ads.creatives, i, { ...ads.creatives[i]!, ...patch }) });

  return (
    <div className="stack">
      <p className="muted">Free (and, if ticked, signed-out) users see a skippable full-screen house ad at this cadence. Paid plans never do.</p>
      <div className="row">
        <label className="inline">
          <input type="checkbox" checked={ads.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          Adverts on
        </label>
        <label className="inline">
          <input type="checkbox" checked={ads.audience.anonymous} onChange={(e) => set({ audience: { anonymous: e.target.checked } })} />
          Show to signed-out users
        </label>
      </div>
      <div className="row">
        {CADENCE.map(({ key, label, hint }) => (
          <label key={key}>
            {label}
            <input type="number" step={1} value={Number.isFinite(ads[key]) ? ads[key] : ''} onChange={(e) => set({ [key]: e.target.value === '' ? Number.NaN : Number(e.target.value) })} />
            <span className="muted small">{hint}</span>
            <FieldError message={errors[key]} />
          </label>
        ))}
      </div>

      <h2>Creatives</h2>
      {ads.enabled && ads.creatives.length === 0 ? <p className="error">Adverts are on but there are no creatives: nothing will show.</p> : null}
      {ads.creatives.map((creative, i) => {
        const e = errorsUnder(errors, `creatives.${i}`);
        return (
          <fieldset key={`${creative.id}-${i}`} className="stack">
            <legend>{creative.title || '(untitled)'} · {weightShare(ads.creatives, i)}% of impressions</legend>
            <div className="row">
              <label>
                Id
                <input value={creative.id} onChange={(ev) => setCreative(i, { id: ev.target.value })} />
                <FieldError message={e.id} />
              </label>
              <label className="grow">
                Title
                <input value={creative.title} onChange={(ev) => setCreative(i, { title: ev.target.value })} />
                <FieldError message={e.title} />
              </label>
              <label>
                Weight (1–100)
                <input type="number" min={1} max={100} value={Number.isFinite(creative.weight) ? creative.weight : ''} onChange={(ev) => setCreative(i, { weight: ev.target.value === '' ? Number.NaN : Number(ev.target.value) })} />
                <FieldError message={e.weight} />
              </label>
            </div>
            <label>
              Body
              <textarea rows={2} value={creative.body} onChange={(ev) => setCreative(i, { body: ev.target.value })} />
            </label>
            <ImageField label="Image" value={creative.imageUrl} nullable={false} error={e.imageUrl} onChange={(url) => setCreative(i, { imageUrl: url ?? '' })} />
            {creative.imageUrl ? <img className="creative-thumb" src={creative.imageUrl} alt="" /> : null}
            <div className="row">
              <label>
                Button label
                <input value={creative.cta.label} onChange={(ev) => setCreative(i, { cta: { ...creative.cta, label: ev.target.value } })} />
                <FieldError message={e['cta.label']} />
              </label>
              <label className="grow">
                Button link
                <input value={creative.cta.href} onChange={(ev) => setCreative(i, { cta: { ...creative.cta, href: ev.target.value } })} />
                <FieldError message={e['cta.href']} />
              </label>
              <button type="button" className="danger" onClick={() => window.confirm(`Remove creative “${creative.title}”?`) && set({ creatives: removeAt(ads.creatives, i) })}>
                Remove
              </button>
            </div>
          </fieldset>
        );
      })}
      <div>
        <button type="button" onClick={() => set({ creatives: [...ads.creatives, newCreative()] })}>Add creative</button>
      </div>
    </div>
  );
}
