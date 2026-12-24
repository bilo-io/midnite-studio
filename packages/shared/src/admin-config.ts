import { z } from 'zod';

import { MIDNITE_APP_IDS } from './midnite-link';
import { defaultRemoteConfig, RemoteConfigSchema, type RemoteConfig } from './remote-config';

// The remote-config editor's wire contract (Phase 157 Theme F): what
// `packages/server`'s `/api/admin/config/*` routes answer and what
// `packages/admin` parses and validates with. Like `admin.ts`, deliberately not
// in the `shared` barrel — only the server and the admin app import it.

const isoDateTime = z.iso.datetime({ offset: true });

/**
 * What the owner edits: the three content sections of a {@link RemoteConfig}.
 * `schemaVersion`, `version` and `publishedAt` are stamped by Publish, never typed.
 */
export const RemoteConfigDraftSchema = RemoteConfigSchema.pick({ flags: true, banners: true, ads: true });
export type RemoteConfigDraft = z.infer<typeof RemoteConfigDraftSchema>;

/** The starting draft when nothing has been saved or published: every built-in key, launcher apps included. */
export function defaultRemoteConfigDraft(): RemoteConfigDraft {
  const { flags, banners, ads } = defaultRemoteConfig({ appIds: MIDNITE_APP_IDS });
  return { flags, banners, ads };
}

/** The draft half of a published body (a stored body that fails today's schema is null). */
export function draftFromConfig(body: unknown): RemoteConfigDraft | null {
  const parsed = RemoteConfigDraftSchema.safeParse(body);
  return parsed.success ? parsed.data : null;
}

/** `GET /api/admin/config/draft` */
export const AdminConfigDraftSchema = z.object({
  draft: RemoteConfigDraftSchema,
  /** Null until someone saves (the draft was seeded from the live version or the defaults). */
  updatedBy: z.string().nullable(),
  updatedAt: isoDateTime.nullable(),
  /** The latest published version; 0 when nothing has been published. */
  publishedVersion: z.number().int().nonnegative(),
  /** True when the draft differs from what `/api/v1/config` serves. */
  unpublished: z.boolean(),
});
export type AdminConfigDraft = z.infer<typeof AdminConfigDraftSchema>;

/** `PUT /api/admin/config/draft` body. */
export const AdminSaveDraftRequestSchema = z.object({ draft: RemoteConfigDraftSchema });
export type AdminSaveDraftRequest = z.infer<typeof AdminSaveDraftRequestSchema>;

/** `POST /api/admin/config/rollback` body. */
export const AdminRollbackRequestSchema = z.object({ version: z.number().int().positive() });
export type AdminRollbackRequest = z.infer<typeof AdminRollbackRequestSchema>;

export const AdminConfigVersionSchema = z.object({
  version: z.number().int().positive(),
  publishedBy: z.string(),
  /** The publisher's email, or null when that user is gone. */
  publishedByEmail: z.string().nullable(),
  publishedAt: isoDateTime,
});
export type AdminConfigVersion = z.infer<typeof AdminConfigVersionSchema>;

/** `GET /api/admin/config/versions` — newest first, at most {@link CONFIG_VERSIONS_LIMIT}. */
export const AdminConfigVersionListSchema = z.object({ items: z.array(AdminConfigVersionSchema) });
export type AdminConfigVersionList = z.infer<typeof AdminConfigVersionListSchema>;
export const CONFIG_VERSIONS_LIMIT = 50;

/** `POST /api/admin/config/publish` answer. */
export const AdminPublishResultSchema = z.object({ version: z.number().int().positive(), publishedAt: isoDateTime });
export type AdminPublishResult = z.infer<typeof AdminPublishResultSchema>;

// ── Upload ──────────────────────────────────────────────────────────────────

/** Banner and creative images: at most 512 KB, png/jpg/webp only (checked by magic bytes, not the declared type). */
export const CONFIG_UPLOAD_MAX_BYTES = 512 * 1024;
export const CONFIG_UPLOAD_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type ConfigUploadType = (typeof CONFIG_UPLOAD_TYPES)[number];
/** The multipart field the file travels in. */
export const CONFIG_UPLOAD_FIELD = 'file';
/** Uploaded images are served from the server origin under this path (a rewrite to Blob storage). */
export const CONFIG_MEDIA_PATH = '/media';

/** `POST /api/admin/config/upload` answer: a URL on the server origin, ready for `imageUrl`. */
export const AdminUploadResultSchema = z.object({ url: z.url(), contentType: z.enum(CONFIG_UPLOAD_TYPES), size: z.number().int().positive() });
export type AdminUploadResult = z.infer<typeof AdminUploadResultSchema>;

/** The image type the bytes actually are, or null for anything else. */
export function sniffImageType(bytes: Uint8Array): ConfigUploadType | null {
  const at = (i: number) => bytes[i];
  if (bytes.length >= 8 && at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47 && at(4) === 0x0d && at(5) === 0x0a && at(6) === 0x1a && at(7) === 0x0a) {
    return 'image/png';
  }
  if (bytes.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg';
  if (
    bytes.length >= 12 &&
    at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46 &&
    at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

// ── Diff ────────────────────────────────────────────────────────────────────

/** What Publish changes, for the `config.publish` audit row and the editor's "unpublished" note. */
export interface RemoteConfigDiff {
  flagsChanged: string[];
  flagsAdded: string[];
  flagsRemoved: string[];
  bannersAdded: string[];
  bannersRemoved: string[];
  bannersChanged: string[];
  adsChanged: boolean;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function diffRemoteConfig(before: RemoteConfigDraft, after: RemoteConfigDraft): RemoteConfigDiff {
  const flagsChanged: string[] = [];
  const flagsAdded: string[] = [];
  const flagsRemoved: string[] = [];
  for (const [key, flag] of Object.entries(after.flags)) {
    const prev = before.flags[key];
    if (!prev) flagsAdded.push(key);
    else if (!same(prev, flag)) flagsChanged.push(key);
  }
  for (const key of Object.keys(before.flags)) if (!(key in after.flags)) flagsRemoved.push(key);

  const beforeBanners = new Map(before.banners.map((b) => [b.id, b]));
  const afterIds = new Set(after.banners.map((b) => b.id));
  const bannersAdded: string[] = [];
  const bannersChanged: string[] = [];
  for (const banner of after.banners) {
    const prev = beforeBanners.get(banner.id);
    if (!prev) bannersAdded.push(banner.id);
    else if (!same(prev, banner)) bannersChanged.push(banner.id);
  }
  const bannersRemoved = before.banners.filter((b) => !afterIds.has(b.id)).map((b) => b.id);

  return { flagsChanged, flagsAdded, flagsRemoved, bannersAdded, bannersRemoved, bannersChanged, adsChanged: !same(before.ads, after.ads) };
}

export function isEmptyDiff(diff: RemoteConfigDiff): boolean {
  return (
    !diff.adsChanged &&
    diff.flagsChanged.length + diff.flagsAdded.length + diff.flagsRemoved.length +
      diff.bannersAdded.length + diff.bannersRemoved.length + diff.bannersChanged.length === 0
  );
}

/** Field-level errors keyed by dotted path (`banners.0.title`), first message per path. */
export function draftFieldErrors(draft: unknown): Record<string, string> {
  const parsed = RemoteConfigDraftSchema.safeParse(draft);
  if (parsed.success) return {};
  const errors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path.map(String).join('.') || '(draft)';
    errors[key] ??= issue.message;
  }
  return errors;
}

/** Duplicate banner or creative ids, which the schema alone does not catch. */
export function duplicateIdErrors(draft: RemoteConfigDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  const check = (ids: string[], prefix: string) => {
    const seen = new Set<string>();
    ids.forEach((id, i) => {
      if (seen.has(id)) errors[`${prefix}.${i}.id`] = `Duplicate id "${id}"`;
      seen.add(id);
    });
  };
  check(draft.banners.map((b) => b.id), 'banners');
  check(draft.ads.creatives.map((c) => c.id), 'ads.creatives');
  return errors;
}

/** Every problem with a draft: schema issues plus duplicate ids. Empty when it may be saved. */
export function validateDraft(draft: unknown): { ok: true; draft: RemoteConfigDraft } | { ok: false; errors: Record<string, string> } {
  const parsed = RemoteConfigDraftSchema.safeParse(draft);
  if (!parsed.success) return { ok: false, errors: draftFieldErrors(draft) };
  const dupes = duplicateIdErrors(parsed.data);
  return Object.keys(dupes).length > 0 ? { ok: false, errors: dupes } : { ok: true, draft: parsed.data };
}

/** The published body Publish writes: the draft stamped with its version and time. */
export function publishedBody(draft: RemoteConfigDraft, version: number, publishedAt: Date): RemoteConfig {
  return { schemaVersion: 1, version, publishedAt: publishedAt.toISOString(), ...draft };
}
