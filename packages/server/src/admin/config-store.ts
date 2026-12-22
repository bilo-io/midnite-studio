import { CONFIG_VERSIONS_LIMIT, type AdminConfigVersion, type RemoteConfigDraft } from '@midnite/studio-shared/admin-config';
import { desc, eq, sql } from 'drizzle-orm';

import type { Db } from '../db/client';
import { auditLog, configDrafts, configVersions, user } from '../db/schema';

// Everything `/api/admin/config/*` reads and writes (Phase 157 Theme F), behind
// one interface so the handlers are tested with a fake. Every mutation writes
// its `audit_log` row in the same statement or batch as the change.

/** The one row `config_drafts` holds: there is a single shared draft. */
export const DRAFT_ID = 'current';

export const CONFIG_AUDIT = {
  draftSaved: 'config.draft_saved',
  publish: 'config.publish',
  rollback: 'config.rollback',
  upload: 'config.upload',
} as const;

export interface StoredDraft {
  body: unknown;
  updatedBy: string;
  updatedAt: Date;
}

export interface StoredVersion {
  version: number;
  body: unknown;
}

export interface ConfigStore {
  getDraft(): Promise<StoredDraft | null>;
  latestPublished(): Promise<StoredVersion | null>;
  getVersion(version: number): Promise<StoredVersion | null>;
  listVersions(): Promise<AdminConfigVersion[]>;
  /** Upserts the draft and writes `config.draft_saved` (or `config.rollback`) with `meta`. */
  saveDraft(actorUserId: string, draft: RemoteConfigDraft, audit: { action: string; meta: Record<string, unknown> }, now: Date): Promise<void>;
  /**
   * Inserts `config_versions` (latest + 1) with `body` stamped with that version
   * and writes `config.publish`. Null when another publish took the version first.
   */
  publish(actorUserId: string, body: Record<string, unknown>, meta: Record<string, unknown>, now: Date): Promise<number | null>;
  /** Writes `config.upload` for an image stored in Blob. */
  recordUpload(actorUserId: string, meta: { url: string; contentType: string; size: number }): Promise<void>;
}

export function createPostgresConfigStore(getDb: () => Db): ConfigStore {
  return {
    async getDraft() {
      const [row] = await getDb()
        .select({ body: configDrafts.body, updatedBy: configDrafts.updatedBy, updatedAt: configDrafts.updatedAt })
        .from(configDrafts)
        .where(eq(configDrafts.id, DRAFT_ID));
      return row ?? null;
    },

    async latestPublished() {
      const [row] = await getDb()
        .select({ version: configVersions.version, body: configVersions.body })
        .from(configVersions)
        .orderBy(desc(configVersions.version))
        .limit(1);
      return row ?? null;
    },

    async getVersion(version) {
      const [row] = await getDb()
        .select({ version: configVersions.version, body: configVersions.body })
        .from(configVersions)
        .where(eq(configVersions.version, version));
      return row ?? null;
    },

    async listVersions() {
      const rows = await getDb()
        .select({
          version: configVersions.version,
          publishedBy: configVersions.publishedBy,
          publishedByEmail: user.email,
          publishedAt: configVersions.publishedAt,
        })
        .from(configVersions)
        .leftJoin(user, eq(user.id, configVersions.publishedBy))
        .orderBy(desc(configVersions.version))
        .limit(CONFIG_VERSIONS_LIMIT);
      return rows.map((r) => ({ ...r, publishedByEmail: r.publishedByEmail ?? null, publishedAt: r.publishedAt.toISOString() }));
    },

    async saveDraft(actorUserId, draft, audit, now) {
      const db = getDb();
      await db.batch([
        db
          .insert(configDrafts)
          .values({ id: DRAFT_ID, body: draft, updatedBy: actorUserId, updatedAt: now })
          .onConflictDoUpdate({ target: configDrafts.id, set: { body: draft, updatedBy: actorUserId, updatedAt: now } }),
        db.insert(auditLog).values({ actorUserId, action: audit.action, target: 'config:draft', meta: audit.meta }),
      ]);
    },

    async publish(actorUserId, body, meta, now) {
      // One statement: the next version number, the stamped body, and the audit
      // row only if the insert won (a concurrent publish loses on the primary key).
      // `version` is always written explicitly here, so the column's serial
      // sequence is never used; nothing may insert a version without one.
      const result = await getDb().execute(sql`
        with next as (
          select coalesce(max(${configVersions.version}), 0) + 1 as n from ${configVersions}
        ), inserted as (
          insert into ${configVersions} (version, body, published_by, published_at)
          select n, jsonb_set(${JSON.stringify(body)}::jsonb, '{version}', to_jsonb(n)), ${actorUserId}, ${now.toISOString()}::timestamptz
          from next
          on conflict (version) do nothing
          returning version
        ), audited as (
          insert into ${auditLog} (actor_user_id, action, target, meta)
          select ${actorUserId}, ${CONFIG_AUDIT.publish}, 'config:v' || version, ${JSON.stringify(meta)}::jsonb || jsonb_build_object('version', version)
          from inserted
        )
        select version from inserted`);
      const row = result.rows[0] as { version: number | string } | undefined;
      return row ? Number(row.version) : null;
    },

    async recordUpload(actorUserId, meta) {
      await getDb().insert(auditLog).values({ actorUserId, action: CONFIG_AUDIT.upload, target: 'config:media', meta });
    },
  };
}
