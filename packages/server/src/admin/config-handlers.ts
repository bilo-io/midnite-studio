import { randomUUID } from 'node:crypto';

import {
  AdminRollbackRequestSchema,
  CONFIG_MEDIA_PATH,
  CONFIG_UPLOAD_FIELD,
  CONFIG_UPLOAD_MAX_BYTES,
  defaultRemoteConfigDraft,
  diffRemoteConfig,
  draftFromConfig,
  isEmptyDiff,
  publishedBody,
  sniffImageType,
  validateDraft,
  type AdminConfigDraft,
  type AdminPublishResult,
  type AdminUploadResult,
  type ConfigUploadType,
  type RemoteConfigDraft,
} from '@midnite/studio-shared/admin-config';
import { MIDNITE_SERVER_ORIGIN } from '@midnite/studio-shared/server-origin';

import { adminRoute, type RequireAdminClient } from '../lib/admin-client';
import { fail, ok } from '../lib/respond';
import { CONFIG_AUDIT, type ConfigStore } from './config-store';

// `/api/admin/config/*` (Phase 157 Theme F): the remote-config editor's API.
// Every member is an `adminRoute` — admin app credential plus an admin-audience
// session — so no desktop or hosted-page session can reach it
// (`admin-routes.test.ts` holds every route file and member to that).
//
// Nothing here is served to apps: `GET /api/v1/config` reads only
// `config_versions`, so a saved draft changes nothing until Publish.

const noStore = { headers: { 'cache-control': 'no-store' } };

/** Thrown by a {@link PutImage} when this deploy has no Blob store configured; the upload answers a conflict. */
export class UploadNotConfiguredError extends Error {
  constructor() {
    super('Image upload is not configured on this server');
    this.name = 'UploadNotConfiguredError';
  }
}

/** Writes an image to Blob storage at `pathname` (public, no random suffix — the name is already random). */
export type PutImage = (pathname: string, bytes: Uint8Array, contentType: ConfigUploadType) => Promise<void>;

export interface ConfigApiDeps {
  requireAdminClient: RequireAdminClient;
  store: ConfigStore;
  /** Blob storage, or undefined when this deploy has no Blob store (upload answers a conflict). */
  putImage?: PutImage;
  /** Drops any cached `/api/v1/config` render after a publish (`revalidatePath`). */
  revalidateConfig?: () => void;
  now?: () => Date;
}

const EXTENSION: Record<ConfigUploadType, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

/** The first problem as one line, for the envelope's `message` (the admin app shows field-level errors itself). */
function firstError(errors: Record<string, string>): string {
  const [path, message] = Object.entries(errors)[0] ?? ['draft', 'Invalid draft'];
  return `${path}: ${message}`;
}

export function makeConfigHandlers(deps: ConfigApiDeps) {
  const { requireAdminClient, store } = deps;
  const now = deps.now ?? (() => new Date());

  /** What is live: the latest published version's draft half, or the built-in defaults. */
  async function live(): Promise<{ version: number; draft: RemoteConfigDraft }> {
    const row = await store.latestPublished();
    const draft = row ? draftFromConfig(row.body) : null;
    return draft && row ? { version: row.version, draft } : { version: row?.version ?? 0, draft: defaultRemoteConfigDraft() };
  }

  return {
    /** `GET /api/admin/config/draft` — the saved draft, or one seeded from what is live. */
    getConfigDraft: adminRoute(requireAdminClient, async () => {
      const [saved, current] = await Promise.all([store.getDraft(), live()]);
      const savedDraft = saved ? draftFromConfig(saved.body) : null;
      const draft = savedDraft ?? current.draft;
      const answer: AdminConfigDraft = {
        draft,
        updatedBy: savedDraft ? saved!.updatedBy : null,
        updatedAt: savedDraft ? saved!.updatedAt.toISOString() : null,
        publishedVersion: current.version,
        unpublished: !isEmptyDiff(diffRemoteConfig(current.draft, draft)),
      };
      return ok(answer, noStore);
    }),

    /** `PUT /api/admin/config/draft { draft }` — validated with `RemoteConfigDraftSchema`; serves nothing. */
    saveConfigDraft: adminRoute(requireAdminClient, async (request, _context, caller) => {
      const body = (await readJson(request)) as { draft?: unknown } | undefined;
      if (!body || typeof body !== 'object' || !('draft' in body)) return fail('invalid', 'A draft is required');
      const checked = validateDraft(body.draft);
      if (!checked.ok) return fail('invalid', firstError(checked.errors));
      const previous = await store.getDraft();
      const before = (previous && draftFromConfig(previous.body)) ?? (await live()).draft;
      const diff = diffRemoteConfig(before, checked.draft);
      await store.saveDraft(caller.userId, checked.draft, { action: CONFIG_AUDIT.draftSaved, meta: { ...diff } }, now());
      return ok(null, noStore);
    }),

    /** `POST /api/admin/config/publish` — the draft becomes `config_versions` latest + 1. */
    publishConfig: adminRoute(requireAdminClient, async (_request, _context, caller) => {
      const saved = await store.getDraft();
      if (!saved) return fail('conflict', 'There is no saved draft to publish');
      const checked = validateDraft(saved.body);
      if (!checked.ok) return fail('conflict', `The saved draft is no longer valid — ${firstError(checked.errors)}`);
      const current = await live();
      const diff = diffRemoteConfig(current.draft, checked.draft);
      if (current.version > 0 && isEmptyDiff(diff)) return fail('conflict', 'The draft matches what is live: nothing to publish');
      const at = now();
      // The version inside the body is stamped by the store with the number it wins.
      const version = await store.publish(caller.userId, publishedBody(checked.draft, 0, at), { from: current.version, ...diff }, at);
      if (version === null) return fail('conflict', 'Someone else published at the same moment. Reload and try again.');
      deps.revalidateConfig?.();
      return ok({ version, publishedAt: at.toISOString() } satisfies AdminPublishResult, noStore);
    }),

    /** `GET /api/admin/config/versions` — newest first, with publisher and time. */
    listConfigVersions: adminRoute(requireAdminClient, async () => ok({ items: await store.listVersions() }, noStore)),

    /** `POST /api/admin/config/rollback { version }` — copies that version into the draft (publish as usual). */
    rollbackConfig: adminRoute(requireAdminClient, async (request, _context, caller) => {
      const body = AdminRollbackRequestSchema.safeParse(await readJson(request));
      if (!body.success) return fail('invalid', 'A version number is required');
      const row = await store.getVersion(body.data.version);
      if (!row) return fail('not-found', `Version ${body.data.version} not found`);
      const draft = draftFromConfig(row.body);
      if (!draft) return fail('conflict', `Version ${body.data.version} does not match today’s config schema`);
      await store.saveDraft(caller.userId, draft, { action: CONFIG_AUDIT.rollback, meta: { version: body.data.version } }, now());
      return ok(null, noStore);
    }),

    /** `POST /api/admin/config/upload` (multipart `file`) — png/jpg/webp, at most 512 KB, stored in Blob. */
    uploadConfigImage: adminRoute(requireAdminClient, async (request, _context, caller) => {
      if (!deps.putImage) return fail('conflict', 'Image upload is not configured on this server');
      const declared = Number(request.headers.get('content-length') ?? '0');
      // Multipart framing adds a little; anything far past the cap is refused before it is read.
      if (declared > CONFIG_UPLOAD_MAX_BYTES + 16 * 1024) return fail('invalid', 'Images may be at most 512 KB');
      let file: FormDataEntryValue | null;
      try {
        file = (await request.formData()).get(CONFIG_UPLOAD_FIELD);
      } catch {
        return fail('invalid', 'Send the image as multipart form data');
      }
      if (!file || typeof file === 'string') return fail('invalid', `Send the image in the "${CONFIG_UPLOAD_FIELD}" field`);
      if (file.size === 0) return fail('invalid', 'The image is empty');
      if (file.size > CONFIG_UPLOAD_MAX_BYTES) return fail('invalid', 'Images may be at most 512 KB');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const contentType = sniffImageType(bytes);
      if (!contentType) return fail('invalid', 'Only PNG, JPEG and WebP images are accepted');
      const pathname = `config/${randomUUID()}.${EXTENSION[contentType]}`;
      try {
        await deps.putImage(pathname, bytes, contentType);
      } catch (error) {
        if (error instanceof UploadNotConfiguredError) return fail('conflict', error.message);
        throw error;
      }
      // If this audit insert fails the blob stays behind, unreferenced: harmless, and cheaper than a delete-on-failure path.
      const url = `${MIDNITE_SERVER_ORIGIN}${CONFIG_MEDIA_PATH}/${pathname}`;
      await store.recordUpload(caller.userId, { url, contentType, size: bytes.length });
      return ok({ url, contentType, size: bytes.length } satisfies AdminUploadResult, noStore);
    }),
  };
}
