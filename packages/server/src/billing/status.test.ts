import { describe, expect, it } from 'vitest';

import { invoiceUpdateAllowed, mapInvoiceStatus, mapSubscriptionStatus } from './status';

describe('mapSubscriptionStatus', () => {
  it.each([
    ['active', 'active', null, false],
    ['trialing', 'trialing', null, false],
    ['past_due', 'past_due', 'payment_failed', false],
    ['unpaid', 'past_due', 'payment_failed', false],
    ['canceled', 'canceled', null, true],
    ['incomplete_expired', 'canceled', 'payment_incomplete', true],
    ['incomplete', 'inactive', 'payment_incomplete', false],
    ['paused', 'inactive', 'paused', false],
    ['something_new', 'inactive', 'unknown', false],
  ] as const)('Stripe %s → %s (%s), falls back to free: %s', (stripe, status, statusReason, fallsBackToFree) => {
    expect(mapSubscriptionStatus(stripe)).toEqual({ status, statusReason, fallsBackToFree });
  });
});

describe('mapInvoiceStatus', () => {
  it.each([
    ['paid', 'PAID'],
    ['open', 'UNPAID'],
    ['draft', 'UNPAID'],
    ['uncollectible', 'UNPAID'],
    ['void', 'VOID'],
    [null, 'UNPAID'],
  ] as const)('Stripe %s → %s', (stripe, ours) => {
    expect(mapInvoiceStatus(stripe)).toBe(ours);
  });
});

describe('invoiceUpdateAllowed', () => {
  it('lets an unpaid invoice become paid or void, and a new one be written', () => {
    expect(invoiceUpdateAllowed(null, 'UNPAID')).toBe(true);
    expect(invoiceUpdateAllowed('UNPAID', 'PAID')).toBe(true);
    expect(invoiceUpdateAllowed('UNPAID', 'VOID')).toBe(true);
  });

  it('never moves a paid or void invoice back to unpaid', () => {
    expect(invoiceUpdateAllowed('PAID', 'UNPAID')).toBe(false);
    expect(invoiceUpdateAllowed('VOID', 'UNPAID')).toBe(false);
    expect(invoiceUpdateAllowed('PAID', 'PAID')).toBe(true);
  });
});
