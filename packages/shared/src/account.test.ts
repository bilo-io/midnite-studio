import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  ANONYMOUS_ENTITLEMENTS,
  API_FAIL_KINDS,
  AccountSummarySchema,
  ApiResultSchema,
  EntitlementsSchema,
  InvoiceSummarySchema,
  PlanIdSchema,
  RoleSchema,
  SubscriptionStatusSchema,
  SubscriptionSummarySchema,
} from './account';

const TENANT = '7f1c2a9e-4b3d-4e8f-9a1b-2c3d4e5f6a7b';
const NOW = '2026-12-12T10:00:00.000Z';

const roundTrip = <S extends z.ZodType>(schema: S, value: z.input<S>) =>
  expect(schema.parse(JSON.parse(JSON.stringify(value)))).toEqual(value);

describe('account wire contract', () => {
  it('round-trips an account summary', () => {
    roundTrip(AccountSummarySchema, {
      userId: 'usr_abc123',
      email: 'ada@example.com',
      name: null,
      tenantId: TENANT,
      tenantName: 'Ada',
      role: 'admin',
      isPlatformAdmin: false,
    });
  });

  it('round-trips a subscription summary', () => {
    roundTrip(SubscriptionSummarySchema, {
      planId: 'pro',
      status: 'past_due',
      statusReason: 'payment_failed',
      startDate: NOW,
      endDate: null,
      cancelAtPeriodEnd: true,
    });
  });

  it('round-trips entitlements, and the anonymous constant is valid', () => {
    roundTrip(EntitlementsSchema, {
      planId: 'team',
      status: 'active',
      anonymous: false,
      features: ['sync', 'seats'],
      validUntil: '2026-12-13T10:00:00+00:00',
      fetchedAt: NOW,
    });
    expect(EntitlementsSchema.parse(ANONYMOUS_ENTITLEMENTS)).toEqual(ANONYMOUS_ENTITLEMENTS);
    expect(ANONYMOUS_ENTITLEMENTS).toMatchObject({ planId: 'free', anonymous: true, features: [] });
    expect(Object.isFrozen(ANONYMOUS_ENTITLEMENTS)).toBe(true);
  });

  it('round-trips an invoice summary', () => {
    roundTrip(InvoiceSummarySchema, {
      id: TENANT,
      dueDate: NOW,
      amountDue: 1200,
      currency: 'usd',
      status: 'UNPAID',
      hostedInvoiceUrl: 'https://invoice.stripe.com/i/acct_1/test',
    });
  });

  it('rejects an unknown role, plan or status', () => {
    expect(RoleSchema.safeParse('owner').success).toBe(false);
    expect(PlanIdSchema.safeParse('enterprise').success).toBe(false);
    expect(SubscriptionStatusSchema.safeParse('paused').success).toBe(false);
    expect(
      AccountSummarySchema.safeParse({
        userId: 'u',
        email: 'a@b.co',
        name: 'A',
        tenantId: TENANT,
        tenantName: 'T',
        role: 'owner',
        isPlatformAdmin: false,
      }).success,
    ).toBe(false);
  });

  it('rejects a Date where the wire carries an ISO string', () => {
    expect(
      SubscriptionSummarySchema.safeParse({
        planId: 'free',
        status: 'active',
        statusReason: null,
        startDate: new Date(),
        endDate: null,
        cancelAtPeriodEnd: false,
      }).success,
    ).toBe(false);
  });

  describe('ApiResultSchema', () => {
    const Result = ApiResultSchema(PlanIdSchema);

    it('parses ok and every failure kind', () => {
      expect(Result.parse({ ok: true, data: 'pro' })).toEqual({ ok: true, data: 'pro' });
      for (const kind of API_FAIL_KINDS) {
        expect(Result.parse({ ok: false, kind, message: 'm' })).toEqual({ ok: false, kind, message: 'm' });
      }
    });

    it('carries the server envelope kinds, rate-limited included', () => {
      expect([...API_FAIL_KINDS]).toEqual([
        'unauthorized',
        'forbidden',
        'not-found',
        'invalid',
        'conflict',
        'rate-limited',
        'error',
      ]);
    });

    it('rejects bad data and unknown kinds', () => {
      expect(Result.safeParse({ ok: true, data: 'enterprise' }).success).toBe(false);
      expect(Result.safeParse({ ok: false, kind: 'teapot', message: 'm' }).success).toBe(false);
    });
  });
});

describe('account IPC contract (Theme C)', () => {
  it('keeps sign-in optional for the alpha', async () => {
    const { AUTH_REQUIRED } = await import('./account');
    expect(AUTH_REQUIRED).toBe(false);
  });

  it('names the channels both apps expose', async () => {
    const { ACCOUNT_CHANNELS } = await import('./account');
    expect(ACCOUNT_CHANNELS).toEqual({
      get: 'account:get',
      signIn: 'account:signIn',
      signUp: 'account:signUp',
      signOut: 'account:signOut',
      // Phase 156 Theme D: abandon a pending browser sign-in without touching a session.
      cancel: 'account:cancel',
      changed: 'account:changed',
    });
  });

  it('parses a desktop token answer and refuses one without a token', async () => {
    const { DesktopTokenResponseSchema, AccountGetResponseSchema } = await import('./account');
    const account = {
      userId: 'u1',
      email: 'ada@example.test',
      name: null,
      tenantId: '00000000-0000-4000-8000-000000000001',
      tenantName: "Ada's workspace",
      role: 'admin',
      isPlatformAdmin: false,
    };
    expect(
      DesktopTokenResponseSchema.safeParse({ ok: true, data: { token: 't', expiresAt: '2027-01-01T00:00:00.000Z', account } }).success,
    ).toBe(true);
    expect(DesktopTokenResponseSchema.safeParse({ ok: true, data: { expiresAt: '2027-01-01T00:00:00.000Z', account } }).success).toBe(false);
    expect(AccountGetResponseSchema.parse({ ok: true, value: null })).toEqual({ ok: true, value: null });
    expect(AccountGetResponseSchema.safeParse({ ok: false, kind: 'error', message: 'timed out' }).success).toBe(true);
  });
});
