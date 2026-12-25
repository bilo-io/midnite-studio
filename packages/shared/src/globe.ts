import { z } from 'zod';

/**
 * Shared geospatial & hologram-globe wire types.
 *
 * Zod only — imported by `@midnite/studio-frame/globe`, Vanguard, and any
 * future feature/app that mounts a globe tile.
 */

/** ISO 3166-1 alpha-2 code (plus user-assigned XK and synthetic disputed XS/XN). */
export const Iso2CodeSchema = z.string().regex(/^[A-Z]{2}$/, 'ISO2 code must be two uppercase ASCII letters');
export type Iso2Code = z.infer<typeof Iso2CodeSchema>;

export const CONTINENT_IDS = [
  'africa',
  'antarctica',
  'asia',
  'europe',
  'north-america',
  'oceania',
  'south-america',
] as const;
export const ContinentIdSchema = z.enum(CONTINENT_IDS);
export type ContinentId = z.infer<typeof ContinentIdSchema>;

export const HEMISPHERE_IDS = ['northern', 'southern', 'eastern', 'western'] as const;
export const HemisphereIdSchema = z.enum(HEMISPHERE_IDS);
export type HemisphereId = z.infer<typeof HemisphereIdSchema>;

export const POLITICAL_BLOC_IDS = [
  'nato',
  'eu',
  'brics',
  'g7',
  'g20',
  'five-eyes',
  'asean',
  'au',
  'oecd',
  'opec',
  'mercosur',
  'sco',
] as const;
export const PoliticalBlocIdSchema = z.enum(POLITICAL_BLOC_IDS);
export type PoliticalBlocId = z.infer<typeof PoliticalBlocIdSchema>;

export const GlobeAnnotationToneSchema = z.enum(['info', 'warn', 'danger', 'accent', 'user']);
export type GlobeAnnotationTone = z.infer<typeof GlobeAnnotationToneSchema>;

export const GlobeAnnotationSchema = z.object({
  id: z.string().min(1),
  countryIso2: Iso2CodeSchema,
  label: z.string().min(1).max(120),
  detail: z.string().max(400).optional(),
  badge: z.string().max(40).optional(),
  tone: GlobeAnnotationToneSchema.optional(),
  priority: z.number().optional(),
  /** Optional coordinate override `[lat, lon]`; defaults to country visual centroid. */
  anchor: z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]).optional(),
});
export type GlobeAnnotation = z.infer<typeof GlobeAnnotationSchema>;
