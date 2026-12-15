import { z } from 'zod';

import { PlanIdSchema } from './account';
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

export const BANNER_DESIGNS = ['promo', 'release', 'warning', 'minimal'] as const;
export const BannerDesignSchema = z.enum(BANNER_DESIGNS);
export type BannerDesign = z.infer<typeof BannerDesignSchema>;

const isoDateTime = z.iso.datetime({ offset: true });

export const BannerSchema = z.object({
  id: z.string().min(1),
  design: BannerDesignSchema.default('promo'),
  title: z.string().min(1),
  body: z.string().default(''),
  ctaLabel: z.string().min(1).optional(),
  ctaUrl: z.string().min(1).optional(),
  imageUrl: z.string().min(1).optional(),
  startsAt: isoDateTime.optional(),
  endsAt: isoDateTime.optional(),
  targetTiers: z.array(TierSchema).optional(),
  placements: z.array(z.string().min(1)).optional(),
});
export type Banner = z.infer<typeof BannerSchema>;

function isServerOriginImageUrl(value: string): boolean {
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  try {
    const url = new URL(value);
    return url.origin === MIDNITE_SERVER_ORIGIN;
  } catch {
    return false;
  }
}

export const AdCreativeCtaSchema = z.object({
  label: z.string().min(1),
  href: z.string().min(1),
});
export type AdCreativeCta = z.infer<typeof AdCreativeCtaSchema>;

export const AdCreativeSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  body: z.string().default(''),
  imageUrl: z
    .string()
    .min(1)
    .refine(isServerOriginImageUrl, 'imageUrl must be on the Midnyte server origin or a root-relative path'),
  cta: AdCreativeCtaSchema,
  weight: z.number().int().min(1).max(100),
});
export type AdCreative = z.infer<typeof AdCreativeSchema>;

export const AdCadenceSchema = z.object({
  enabled: z.boolean(),
  everyActiveMinutes: z.number().int().min(5).max(240),
  maxPerDay: z.number().int().min(0).max(20),
  skipAfterSeconds: z.number().int().min(0).max(30),
  graceFirstSessionMinutes: z.number().int().min(0).max(120),
  audience: z.object({
    anonymous: z.boolean(),
  }),
  creatives: z.array(AdCreativeSchema),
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
      everyActiveMinutes: 30,
      maxPerDay: 3,
      skipAfterSeconds: 5,
      graceFirstSessionMinutes: 15,
      audience: { anonymous: true },
      creatives: [],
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

/** IPC channel constants for house-ad interstitials (Studio and suite apps only; never the launcher). */
export const ADS_CHANNELS = {
  show: 'mstudio:ads:show',
  dismissed: 'mstudio:ads:dismissed',
  reportActivity: 'mstudio:ads:report-activity',
  setGateOpen: 'mstudio:ads:set-gate-open',
} as const;

export type AdsActivityKind = 'window' | 'terminal' | 'agent';

export interface AdsShowPayload {
  creative: AdCreative;
  skipAfterSeconds: number;
}

export interface AdsBridge {
  onShow(listener: (payload: AdsShowPayload) => void): () => void;
  dismissed(creativeId: string): Promise<void>;
  reportActivity(kind: AdsActivityKind): Promise<void>;
  setGateOpen(open: boolean): Promise<void>;
}
