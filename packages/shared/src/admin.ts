import { z } from 'zod';

import { InvoiceStatusSchema, PlanIdSchema, RoleSchema, SubscriptionStatusSchema } from './account';

// The admin console's wire contract (Phase 156 Theme G): what `packages/server`'s
// `/api/admin/*` routes answer and what `packages/admin` parses them with.
//
// Deliberately NOT exported from the `shared` barrel: no Midnite app has any
// business with these shapes, and only the admin app (and the server) import the
// subpath `@midnite/studio-shared/admin`.
//
// Dates are ISO-8601 strings on the wire, as in `account.ts`.

const isoDateTime = z.iso.datetime({ offset: true });

/**
 * The three headers the admin app's server side sends. `Authorization` carries
 * the app credential (`Admin-App <ADMIN_APP_SECRET>`), so the admin user's
 * session token travels in its own header rather than as a `Bearer`.
 */
export const ADMIN_HEADERS = {
  client: 'x-midnite-client',
  session: 'x-midnite-admin-session',
} as const;
export const ADMIN_CLIENT_ID = 'admin';
export const ADMIN_APP_SCHEME = 'Admin-App';

/**
 * The message of the gate's 404 (`requireAdminClient`): every refusal reads the
 * same. A handler's own not-found names its thing ("User not found"), so the
 * admin app can tell "your session is gone" from "no such user".
 */
export const ADMIN_GATE_REFUSAL = 'Not found';

/** Admin sessions last 12 hours and never slide. */
export const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/** A page of users or audit rows. */
export const ADMIN_PAGE_SIZE = 50;

export const AdminSignInRequestSchema = z.object({
  email: z.email().max(320),
  password: z.string().min(1).max(512),
});
export type AdminSignInRequest = z.infer<typeof AdminSignInRequestSchema>;

export const AdminIdentitySchema = z.object({
  userId: z.string().min(1),
  email: z.string(),
  name: z.string().nullable(),
});
export type AdminIdentity = z.infer<typeof AdminIdentitySchema>;

/** The sign-in answer. Only the admin app's server side ever sees `token`. */
export const AdminSignInResponseSchema = z.object({
  token: z.string().min(1),
  expiresAt: isoDateTime,
  admin: AdminIdentitySchema,
});
export type AdminSignInResponse = z.infer<typeof AdminSignInResponseSchema>;

export const AdminOverviewSchema = z.object({
  users: z.number().int().nonnegative(),
  tenants: z.number().int().nonnegative(),
  activeSubscriptionsByPlan: z.record(PlanIdSchema, z.number().int().nonnegative()),
  unpaidInvoices: z.number().int().nonnegative(),
  signUpsLast7Days: z.number().int().nonnegative(),
});
export type AdminOverview = z.infer<typeof AdminOverviewSchema>;

export const AdminUserRowSchema = z.object({
  id: z.string().min(1),
  email: z.string(),
  name: z.string().nullable(),
  isPlatformAdmin: z.boolean(),
  createdAt: isoDateTime,
});
export type AdminUserRow = z.infer<typeof AdminUserRowSchema>;

export const AdminUserPageSchema = z.object({
  items: z.array(AdminUserRowSchema),
  nextCursor: z.string().nullable(),
});
export type AdminUserPage = z.infer<typeof AdminUserPageSchema>;

export const AdminMembershipSchema = z.object({
  tenantId: z.uuid(),
  tenantName: z.string(),
  tenantKind: z.enum(['personal', 'team']),
  role: RoleSchema,
});
export type AdminMembership = z.infer<typeof AdminMembershipSchema>;

export const AdminUserDetailSchema = AdminUserRowSchema.extend({
  emailVerified: z.boolean(),
  defaultTenantId: z.uuid().nullable(),
  activeSessions: z.number().int().nonnegative(),
  memberships: z.array(AdminMembershipSchema),
});
export type AdminUserDetail = z.infer<typeof AdminUserDetailSchema>;

export const AdminDeleteUserRequestSchema = z.object({ confirmEmail: z.string().min(1) });
export type AdminDeleteUserRequest = z.infer<typeof AdminDeleteUserRequestSchema>;

export const AdminRevokeSessionsResultSchema = z.object({ revoked: z.number().int().nonnegative() });

export const AdminSubscriptionSchema = z.object({
  planId: PlanIdSchema,
  status: SubscriptionStatusSchema,
  statusReason: z.string().nullable(),
  startDate: isoDateTime,
  endDate: isoDateTime.nullable(),
  cancelAtPeriodEnd: z.boolean(),
  seats: z.number().int().positive(),
  source: z.enum(['stripe', 'admin']),
  hasStripeSubscription: z.boolean(),
});
export type AdminSubscription = z.infer<typeof AdminSubscriptionSchema>;

export const AdminTenantMemberSchema = z.object({
  userId: z.string().min(1),
  email: z.string(),
  name: z.string().nullable(),
  role: RoleSchema,
});

export const AdminPaymentMethodSchema = z.object({
  brand: z.string().nullable(),
  last4: z.string().nullable(),
  expMonth: z.number().int().nullable(),
  expYear: z.number().int().nullable(),
  isDefault: z.boolean(),
});

export const AdminInvoiceSchema = z.object({
  id: z.uuid(),
  status: InvoiceStatusSchema,
  amountDue: z.number().int(),
  amountPaid: z.number().int(),
  currency: z.string(),
  periodStart: isoDateTime,
  periodEnd: isoDateTime,
  hostedInvoiceUrl: z.string().nullable(),
});

export const AdminTenantDetailSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.enum(['personal', 'team']),
  createdAt: isoDateTime,
  members: z.array(AdminTenantMemberSchema),
  subscription: AdminSubscriptionSchema.nullable(),
  paymentMethods: z.array(AdminPaymentMethodSchema),
  invoices: z.array(AdminInvoiceSchema),
});
export type AdminTenantDetail = z.infer<typeof AdminTenantDetailSchema>;

/** `POST /api/admin/tenants/:id/subscription-override`. A reason is required: it lands in the audit log. */
export const SubscriptionOverrideRequestSchema = z.object({
  planId: PlanIdSchema,
  status: SubscriptionStatusSchema,
  statusReason: z.string().trim().min(3).max(500),
  endDate: isoDateTime.nullish(),
  cancelStripe: z.boolean().optional(),
});
export type SubscriptionOverrideRequest = z.infer<typeof SubscriptionOverrideRequestSchema>;

export const AdminSubscriptionRowSchema = AdminSubscriptionSchema.extend({
  tenantId: z.uuid(),
  tenantName: z.string(),
});
export type AdminSubscriptionRow = z.infer<typeof AdminSubscriptionRowSchema>;

/** At most 200 rows, newest first; `truncated` says there were more. */
export const AdminSubscriptionListSchema = z.object({ items: z.array(AdminSubscriptionRowSchema), truncated: z.boolean() });

export const AdminAuditRowSchema = z.object({
  id: z.uuid(),
  actorUserId: z.string().nullable(),
  tenantId: z.uuid().nullable(),
  action: z.string(),
  target: z.string(),
  meta: z.record(z.string(), z.unknown()),
  at: isoDateTime,
});
export type AdminAuditRow = z.infer<typeof AdminAuditRowSchema>;

export const AdminAuditPageSchema = z.object({
  items: z.array(AdminAuditRowSchema),
  nextCursor: z.string().nullable(),
});
export type AdminAuditPage = z.infer<typeof AdminAuditPageSchema>;
