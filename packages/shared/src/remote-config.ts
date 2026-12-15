import { z } from 'zod';

import { PlanIdSchema } from './account';
import { FEATURE_FLAG_IDS } from './feature-flags';
import { MODULE_IDS } from './modules';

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
