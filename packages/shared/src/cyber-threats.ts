import { z } from 'zod';

import { Iso2CodeSchema } from './globe';

/**
 * Wire contract for the Global Cyberattack Map threat-intel pipeline.
 *
 * Every outbound feed is fetched and sanitized in the main process; the
 * renderer receives only validated plain-text fields and `https://` links.
 */

export const CYBER_SOURCE_IDS = [
  'ransomware-live',
  'gdelt',
  'the-record',
  'hacker-news',
  'bleeping-computer',
  'cisa',
] as const;
export const CyberSourceIdSchema = z.enum(CYBER_SOURCE_IDS);
export type CyberSourceId = z.infer<typeof CyberSourceIdSchema>;

export const CYBER_INCIDENT_CATEGORIES = [
  'ransomware',
  'breach',
  'apt',
  'ddos',
  'vulnerability',
  'other',
] as const;
export const CyberIncidentCategorySchema = z.enum(CYBER_INCIDENT_CATEGORIES);
export type CyberIncidentCategory = z.infer<typeof CyberIncidentCategorySchema>;

export const HttpsUrlSchema = z
  .string()
  .max(2048)
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'URL must be a valid https:// URL');

export const UtcDateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be formatted as YYYY-MM-DD (UTC)');

export const CyberIncidentSchema = z.object({
  id: z.string().min(1).max(160),
  title: z.string().min(1).max(240),
  summary: z.string().max(400).optional(),
  countryIso2: Iso2CodeSchema,
  /** UTC calendar date (`YYYY-MM-DD`). */
  date: UtcDateStringSchema,
  /** Epoch milliseconds (UTC). */
  publishedAt: z.number().int().nonnegative(),
  category: CyberIncidentCategorySchema,
  threatGroup: z.string().max(80).optional(),
  sector: z.string().max(80).optional(),
  sourceId: CyberSourceIdSchema,
  sourceName: z.string().min(1).max(80),
  url: HttpsUrlSchema.optional(),
});
export type CyberIncident = z.infer<typeof CyberIncidentSchema>;

export const CyberSourceStatusSchema = z.object({
  id: CyberSourceIdSchema,
  name: z.string().min(1).max(80),
  status: z.enum(['ok', 'cached', 'rate-limited', 'error', 'blocked']),
  fetchedAt: z.number().int().nonnegative().nullable(),
  itemCount: z.number().int().nonnegative(),
  error: z.string().max(300).optional(),
});
export type CyberSourceStatus = z.infer<typeof CyberSourceStatusSchema>;

export const CyberThreatSnapshotSchema = z.object({
  fetchedAt: z.number().int().nonnegative(),
  fromCache: z.boolean(),
  stale: z.boolean(),
  incidents: z.array(CyberIncidentSchema),
  sources: z.array(CyberSourceStatusSchema),
});
export type CyberThreatSnapshot = z.infer<typeof CyberThreatSnapshotSchema>;

export const CyberThreatSnapshotResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    snapshot: CyberThreatSnapshotSchema,
  }),
  z.object({
    ok: z.literal(false),
    kind: z.enum(['blocked', 'error']),
    message: z.string().min(1),
    cached: CyberThreatSnapshotSchema.optional(),
  }),
]);
export type CyberThreatSnapshotResult = z.infer<typeof CyberThreatSnapshotResultSchema>;

export const VanguardCyberThreatsChangedPayload = z.undefined();
