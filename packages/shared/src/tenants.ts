import { z } from 'zod';

import { ApiFailKindSchema, RoleSchema, type Role, type SubscriptionSummary } from './account';

/**
 * Phase 156 Theme F — tenants, members and invites on the wire.
 *
 * The `/api/v1/tenants…` request and response bodies (the server answers each in
 * the `ApiResultSchema` envelope), and the `tenants:*` IPC Studio's Team section
 * calls through `window.midniteStudio.tenants`. Who may call what is `rbac.ts`.
 */

export const ACCOUNT_TENANT_KINDS = ['personal', 'team'] as const;
export const TenantKindSchema = z.enum(ACCOUNT_TENANT_KINDS);
export type TenantKind = z.infer<typeof TenantKindSchema>;

const isoDateTime = z.iso.datetime({ offset: true });

/** A tenant name: trimmed, 1–80 characters. */
export const TenantNameSchema = z.string().trim().min(1).max(80);

/** One tenant the caller belongs to (`GET /api/v1/tenants`). */
export const TenantSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: TenantKindSchema,
  role: RoleSchema,
  /** Whether this is the caller's default tenant. */
  isDefault: z.boolean(),
});
export type TenantSummary = z.infer<typeof TenantSummarySchema>;

export const TenantListSchema = z.array(TenantSummarySchema);

/** One member of a tenant. */
export const TenantMemberSchema = z.object({
  userId: z.string().min(1),
  email: z.string(),
  name: z.string().nullable(),
  role: RoleSchema,
  joinedAt: isoDateTime,
});
export type TenantMember = z.infer<typeof TenantMemberSchema>;

/** `GET /api/v1/tenants/:id/members` — the members, and the seat limit when the tenant has one. */
export const TenantMembersSchema = z.object({
  tenantId: z.uuid(),
  kind: TenantKindSchema,
  /** `subscriptions.seats` for a `team` tenant; null for `personal` (always exactly one member). */
  seats: z.number().int().positive().nullable(),
  members: z.array(TenantMemberSchema),
});
export type TenantMembers = z.infer<typeof TenantMembersSchema>;

// ── Request bodies ──────────────────────────────────────────────────────────

/** `POST /api/v1/tenants` and `PATCH /api/v1/tenants/:id`. */
export const TenantNameRequestSchema = z.object({ name: TenantNameSchema });

/** `POST /api/v1/tenants/:id/invites`. */
export const CreateInviteRequestSchema = z.object({ email: z.email().max(320), role: RoleSchema });
export type CreateInviteRequest = z.infer<typeof CreateInviteRequestSchema>;

/** `POST /api/v1/invites/accept`. */
export const AcceptInviteRequestSchema = z.object({ token: z.string().min(16).max(256) });

/** `PATCH /api/v1/tenants/:id/members/:userId`. */
export const SetRoleRequestSchema = z.object({ role: RoleSchema });

/** `POST /api/v1/me/default-tenant`. */
export const SetDefaultTenantRequestSchema = z.object({ tenantId: z.uuid() });

// ── Response bodies ─────────────────────────────────────────────────────────

/** How long an invite link stays valid. */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * An invite as the inviter sees it. `link` (`<origin>/invite/<token>`) is the
 * only place the raw token ever appears — the server stores its sha-256 — and
 * email sending is deferred, so the inviter copies it.
 */
export const InviteCreatedSchema = z.object({
  inviteId: z.uuid(),
  tenantId: z.uuid(),
  email: z.string(),
  role: RoleSchema,
  link: z.url(),
  expiresAt: isoDateTime,
});
export type InviteCreated = z.infer<typeof InviteCreatedSchema>;

export const InviteAcceptedSchema = z.object({ tenantId: z.uuid(), role: RoleSchema });
export type InviteAccepted = z.infer<typeof InviteAcceptedSchema>;

// ── Studio IPC (`window.midniteStudio.tenants`) ─────────────────────────────

export const TENANT_CHANNELS = {
  list: 'tenants:list',
  create: 'tenants:create',
  members: 'tenants:members',
  invite: 'tenants:invite',
  setRole: 'tenants:setRole',
  removeMember: 'tenants:removeMember',
  setDefault: 'tenants:setDefault',
  /** Phase 156 Theme D: the default tenant's subscription (`GET /api/v1/me/subscription`). */
  subscription: 'tenants:subscription',
} as const;

export const TenantsListRequestSchema = z.undefined();
export const TenantsCreateRequestSchema = TenantNameRequestSchema;
export const TenantsMembersRequestSchema = z.object({ tenantId: z.uuid() });
export const TenantsInviteRequestSchema = CreateInviteRequestSchema.extend({ tenantId: z.uuid() });
export const TenantsSetRoleRequestSchema = z.object({ tenantId: z.uuid(), userId: z.string().min(1), role: RoleSchema });
export const TenantsRemoveMemberRequestSchema = z.object({ tenantId: z.uuid(), userId: z.string().min(1) });
export const TenantsSetDefaultRequestSchema = SetDefaultTenantRequestSchema;
export const TenantsSubscriptionRequestSchema = z.undefined();

/**
 * A `tenants:*` failure: the server's own kind (`forbidden`, `conflict`, …) so the
 * UI can say *why*, `unauthorized` when signed out, `error` for anything else
 * (offline, a malformed answer). Never thrown — `GitOpResult`-style.
 */
export const TenantOpFailureSchema = z.object({
  ok: z.literal(false),
  kind: ApiFailKindSchema,
  message: z.string(),
});
export type TenantOpFailure = z.infer<typeof TenantOpFailureSchema>;

export function TenantOpResultSchema<T extends z.ZodType>(value: T) {
  return z.discriminatedUnion('ok', [z.object({ ok: z.literal(true), value }), TenantOpFailureSchema]);
}
export type TenantOpResult<T> = { ok: true; value: T } | TenantOpFailure;

/** `window.midniteStudio.tenants` — Theme D's Team section renders over it. */
export interface TenantsBridge {
  list(): Promise<TenantOpResult<TenantSummary[]>>;
  create(request: { name: string }): Promise<TenantOpResult<TenantSummary>>;
  members(request: { tenantId: string }): Promise<TenantOpResult<TenantMembers>>;
  invite(request: { tenantId: string; email: string; role: Role }): Promise<TenantOpResult<InviteCreated>>;
  setRole(request: { tenantId: string; userId: string; role: Role }): Promise<TenantOpResult<null>>;
  removeMember(request: { tenantId: string; userId: string }): Promise<TenantOpResult<null>>;
  setDefault(request: { tenantId: string }): Promise<TenantOpResult<null>>;
  /** The default tenant's subscription — status, period end, cancel-at-period-end — or `null` (Phase 156 Theme D). */
  subscription(): Promise<TenantOpResult<SubscriptionSummary | null>>;
}
