import { z } from 'zod';

import { PlanIdSchema, type Entitlements } from './account';
import { FEATURE_FLAG_IDS } from './feature-flags';
import { MODULE_IDS } from './modules';
import { MIDNITE_SERVER_ORIGIN } from './server-origin';

/**
 * Phase 157 Theme A — Remote config wire contract.
 *
 * zod only; shared by `packages/server`, `packages/admin`, `packages/runtime`,
 * `packages/frame`, `packages/app`, `packages/desktop`, and `apps/launcher`.
 * Remote config narrows or widens what the local defaults already say; it never
 * ships code.
 */

export const TierSchema = PlanIdSchema;
export type Tier = z.infer<typeof TierSchema>;

export const FLAG_KEY_PATTERN = /^(app|module|feature):[a-z0-9.-]+$|^auth\.required$/;

export const FlagKeySchema = z
  .string()
  .regex(FLAG_KEY_PATTERN, 'flag key must match app:<id>, module:<id>, feature:<id>, or auth.required');
export type FlagKey = z.infer<typeof FlagKeySchema>;

export const RemoteFlagSchema = z.object({
  enabled: z.boolean(),
  minTier: TierSchema,
});
export type RemoteFlag = z.infer<typeof RemoteFlagSchema>;

export const BANNER_PRESETS = ['announcement', 'feature-spotlight', 'promo', 'notice'] as const;
export const BannerPresetSchema = z.enum(BANNER_PRESETS);
export type BannerPreset = z.infer<typeof BannerPresetSchema>;

export const BANNER_APPS = ['launcher', 'studio'] as const;
export const BannerAppSchema = z.enum(BANNER_APPS);
export type BannerApp = z.infer<typeof BannerAppSchema>;

const isoDateTime = z.iso.datetime({ offset: true });

export function isAllowedBannerCtaHref(href: string): boolean {
  try {
    const url = new URL(href);
    return url.protocol === 'https:' || url.protocol === 'midnite-studio:';
  } catch {
    return false;
  }
}

export function isAllowedBannerImageUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.origin === MIDNITE_SERVER_ORIGIN;
  } catch {
    return false;
  }
}

export const BannerCtaSchema = z.object({
  label: z.string().min(1).max(24),
  href: z.string().refine(isAllowedBannerCtaHref, 'CTA href must use https:// or midnite-studio://'),
});
export type BannerCta = z.infer<typeof BannerCtaSchema>;

export const BannerAudienceSchema = z.object({
  tiers: z.array(TierSchema),
  anonymous: z.boolean(),
  apps: z.array(BannerAppSchema),
});
export type BannerAudience = z.infer<typeof BannerAudienceSchema>;

export const BannerSchema = z
  .object({
    id: z.string().min(1),
    preset: BannerPresetSchema,
    title: z.string().min(1).max(60),
    body: z.string().max(140),
    cta: BannerCtaSchema.nullable(),
    imageUrl: z
      .string()
      .refine(isAllowedBannerImageUrl, `imageUrl must be on ${MIDNITE_SERVER_ORIGIN}`)
      .nullable(),
    startsAt: isoDateTime,
    endsAt: isoDateTime,
    audience: BannerAudienceSchema,
    priority: z.number(),
    dismissible: z.boolean(),
  })
  .refine((banner) => Date.parse(banner.endsAt) > Date.parse(banner.startsAt), {
    message: 'endsAt must be after startsAt',
    path: ['endsAt'],
  });
export type Banner = z.infer<typeof BannerSchema>;

export type SelectBannerContext = {
  now: Date | number | string;
  app: BannerApp;
  entitlements: Pick<Entitlements, 'planId' | 'anonymous'>;
  dismissedIds: readonly string[] | ReadonlySet<string>;
};

/**
 * Picks the highest-priority active banner for the current app, audience, and
 * dismissal set, breaking ties by `startsAt` descending.
 */
export function selectBanner(banners: readonly Banner[], context: SelectBannerContext): Banner | null {
  const nowMs = context.now instanceof Date ? context.now.getTime() : typeof context.now === 'number' ? context.now : Date.parse(context.now);
  if (!Number.isFinite(nowMs)) return null;

  const dismissed = context.dismissedIds instanceof Set ? context.dismissedIds : new Set(context.dismissedIds);
  let best: Banner | null = null;
  let bestStartMs = -Infinity;

  for (const banner of banners) {
    if (dismissed.has(banner.id)) continue;
    if (!banner.audience.apps.includes(context.app)) continue;
    if (context.entitlements.anonymous && !banner.audience.anonymous) continue;
    if (banner.audience.tiers.length > 0 && !banner.audience.tiers.includes(context.entitlements.planId)) continue;

    const startsMs = Date.parse(banner.startsAt);
    const endsMs = Date.parse(banner.endsAt);
    if (!(startsMs <= nowMs && nowMs < endsMs)) continue;

    if (
      best === null ||
      banner.priority > best.priority ||
      (banner.priority === best.priority && startsMs > bestStartMs)
    ) {
      best = banner;
      bestStartMs = startsMs;
    }
  }

  return best;
}

export const AdCadenceSchema = z.object({
  enabled: z.boolean(),
  intervalActiveMinutes: z.number().positive(),
  dailyCap: z.number().int().nonnegative(),
  skipAfterSeconds: z.number().nonnegative(),
  quietFirstSession: z.boolean(),
});
export type AdCadence = z.infer<typeof AdCadenceSchema>;

export const RemoteConfigSchema = z.object({
  schemaVersion: z.literal(1),
  version: z.number().int().nonnegative(),
  publishedAt: isoDateTime,
  flags: z.record(FlagKeySchema, RemoteFlagSchema),
  banners: z.array(BannerSchema),
  ads: AdCadenceSchema,
});
export type RemoteConfig = z.infer<typeof RemoteConfigSchema>;

/** Parse an untrusted JSON value into a {@link RemoteConfig}, returning `null` on any validation failure. */
export function parseRemoteConfig(json: unknown): RemoteConfig | null {
  const parsed = RemoteConfigSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

const DEFAULT_PUBLISHED_AT = '2026-12-11T00:00:00.000Z';

/**
 * Built-in offline-safe remote config floor.
 *
 * `shared` does not import `apps/launcher`, so the launcher passes its own
 * `APP_IDS` into `defaultRemoteConfig({ appIds })` while Studio uses
 * {@link DEFAULT_REMOTE_CONFIG}.
 */
export function defaultRemoteConfig(options: { appIds?: readonly string[] } = {}): RemoteConfig {
  const flags: Record<string, RemoteFlag> = {};
  for (const id of options.appIds ?? []) {
    flags[`app:${id}`] = { enabled: true, minTier: 'free' };
  }
  for (const id of MODULE_IDS) {
    flags[`module:${id}`] = { enabled: true, minTier: 'free' };
  }
  for (const id of FEATURE_FLAG_IDS) {
    flags[`feature:${id}`] = {
      enabled: true,
      minTier: id === 'councils.pro' ? 'pro' : 'free',
    };
  }
  flags['auth.required'] = { enabled: false, minTier: 'free' };

  return {
    schemaVersion: 1,
    version: 0,
    publishedAt: DEFAULT_PUBLISHED_AT,
    flags,
    banners: [],
    ads: {
      enabled: false,
      intervalActiveMinutes: 30,
      dailyCap: 3,
      skipAfterSeconds: 5,
      quietFirstSession: true,
    },
  };
}

export const DEFAULT_REMOTE_CONFIG: RemoteConfig = defaultRemoteConfig();

/** IPC channel constants for remote config (shared by Studio and the launcher). */
export const REMOTE_CONFIG_CHANNELS = {
  get: 'mstudio:remote-config:get',
  changed: 'mstudio:remote-config:changed',
} as const;

export interface RemoteConfigBridge {
  get(): Promise<RemoteConfig>;
  onChanged(listener: (config: RemoteConfig) => void): () => void;
}
