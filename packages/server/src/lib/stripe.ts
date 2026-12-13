import Stripe from 'stripe';

import { getEnv } from '../env';

// The one Stripe client. Pinned to a single API version so a Stripe-side default
// change never reshapes the objects the webhook reads; bump it deliberately,
// together with the `stripe` package, and re-read `billing/stripe-objects.ts`.

export const STRIPE_API_VERSION = '2026-11-18.endive' as const;

/** A client for `secretKey`. Tests build one with a dummy key: nothing calls out until a method is used. */
export function createStripe(secretKey: string): Stripe {
  return new Stripe(secretKey, {
    apiVersion: STRIPE_API_VERSION,
    maxNetworkRetries: 2,
    appInfo: { name: 'midnyte-accounts' },
  });
}

let instance: Stripe | undefined;

/** The client over `STRIPE_SECRET_KEY`, built on first use (never at import: builds and tests hold no key). */
export function getStripe(): Stripe {
  instance ??= createStripe(getEnv('stripe').STRIPE_SECRET_KEY);
  return instance;
}
