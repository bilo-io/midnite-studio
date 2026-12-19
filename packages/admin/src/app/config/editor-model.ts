import type { RemoteConfigDraft } from '@midnite/studio-shared/admin-config';
import { FlagKeySchema, type AdCreative, type Banner, type RemoteFlag } from '@midnite/studio-shared/remote-config';

// Pure helpers behind the /config editors (Phase 157 Theme F): no React, so the
// tests run them under bare vitest.

/** The flag table's groups, in the order the editor shows them. */
export const FLAG_GROUPS = ['app', 'module', 'feature', 'other'] as const;
export type FlagGroup = (typeof FLAG_GROUPS)[number];

export function flagGroup(key: string): FlagGroup {
  const prefix = key.split(':')[0];
  return prefix === 'app' || prefix === 'module' || prefix === 'feature' ? prefix : 'other';
}

/** Flag keys grouped and sorted, for the table. */
export function groupedFlagKeys(flags: Record<string, RemoteFlag>): Record<FlagGroup, string[]> {
  const out: Record<FlagGroup, string[]> = { app: [], module: [], feature: [], other: [] };
  for (const key of Object.keys(flags).sort()) out[flagGroup(key)].push(key);
  return out;
}

export function setFlag(draft: RemoteConfigDraft, key: string, patch: Partial<RemoteFlag>): RemoteConfigDraft {
  const current = draft.flags[key] ?? { enabled: true, minTier: 'free' };
  return { ...draft, flags: { ...draft.flags, [key]: { ...current, ...patch } } };
}

/** Adds a custom key, or says why it cannot be added. */
export function addCustomFlag(draft: RemoteConfigDraft, raw: string): { draft: RemoteConfigDraft } | { error: string } {
  const key = raw.trim();
  const parsed = FlagKeySchema.safeParse(key);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Invalid key' };
  if (key in draft.flags) return { error: `${key} already exists` };
  return { draft: setFlag(draft, key, { enabled: true, minTier: 'free' }) };
}

/** Removes a key; built-in keys stay (the editor only offers this for custom ones). */
export function removeFlag(draft: RemoteConfigDraft, key: string): RemoteConfigDraft {
  const { [key]: _removed, ...flags } = draft.flags;
  return { ...draft, flags };
}

// ── UTC date-time inputs ────────────────────────────────────────────────────

/** ISO → the `YYYY-MM-DDTHH:mm` a `datetime-local` input shows, read as UTC. */
export function isoToUtcInput(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 16) : '';
}

/** A `datetime-local` value, read as UTC → ISO (or null when it is not a date). */
export function utcInputToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return null;
  const ms = Date.parse(`${value.length === 16 ? `${value}:00` : value}Z`);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

// ── Banners and creatives ───────────────────────────────────────────────────

const shortId = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 8)}`;

/** A new banner: active from the next whole hour for a week, every app, every audience. */
export function newBanner(now: Date, id = shortId('banner')): Banner {
  const start = new Date(now);
  start.setUTCMinutes(0, 0, 0);
  start.setUTCHours(start.getUTCHours() + 1);
  const end = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
  return {
    id,
    preset: 'announcement',
    title: 'New banner',
    body: '',
    cta: null,
    imageUrl: null,
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    audience: { tiers: [], anonymous: true, apps: ['launcher', 'studio'] },
    priority: 0,
    dismissible: true,
  };
}

export function newCreative(id = shortId('ad')): AdCreative {
  return { id, title: 'New creative', body: '', imageUrl: '', cta: { label: 'Learn more', href: 'https://midnyte.studio' }, weight: 1 };
}

export function replaceAt<T>(list: readonly T[], index: number, value: T): T[] {
  return list.map((item, i) => (i === index ? value : item));
}

export function removeAt<T>(list: readonly T[], index: number): T[] {
  return list.filter((_, i) => i !== index);
}

/** A creative's share of impressions, as a percentage of the total weight. */
export function weightShare(creatives: readonly AdCreative[], index: number): number {
  const total = creatives.reduce((sum, c) => sum + (Number.isFinite(c.weight) ? c.weight : 0), 0);
  const own = creatives[index]?.weight ?? 0;
  return total > 0 ? Math.round((own / total) * 100) : 0;
}

/** Errors under `prefix.` (e.g. `banners.2`), with the prefix taken off. */
export function errorsUnder(errors: Record<string, string>, prefix: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, message] of Object.entries(errors)) {
    if (path === prefix) out[''] = message;
    else if (path.startsWith(`${prefix}.`)) out[path.slice(prefix.length + 1)] = message;
  }
  return out;
}
