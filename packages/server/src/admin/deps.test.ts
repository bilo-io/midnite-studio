import { beforeEach, describe, expect, it, vi } from 'vitest';

// The admin handlers are built with Theme E's billing hooks, so a plan override
// with `cancelStripe: true` (and a user delete) reaches Stripe instead of 409ing.

const made = vi.hoisted(() => ({ deps: undefined as Record<string, unknown> | undefined }));
const cancelSubscription = vi.hoisted(() => vi.fn(async () => {}));
const cancelBilling = vi.hoisted(() => vi.fn(async () => {}));

vi.mock('./handlers', () => ({
  makeAdminHandlers: (deps: Record<string, unknown>) => {
    made.deps = deps;
    return {};
  },
  makeAdminSignInHandler: () => () => new Response(null),
}));
vi.mock('../billing/deps', () => ({ billingStripe: { cancelSubscription }, cancelBilling }));

describe('admin deps', () => {
  beforeEach(() => {
    cancelSubscription.mockClear();
  });

  it('wires cancelStripeSubscription and cancelBilling from the billing module', async () => {
    await import('./deps');
    expect(made.deps?.cancelBilling).toBe(cancelBilling);
    const cancel = made.deps?.cancelStripeSubscription as (id: string) => Promise<void>;
    await cancel('sub_live');
    expect(cancelSubscription).toHaveBeenCalledExactlyOnceWith('sub_live');
  });
});
