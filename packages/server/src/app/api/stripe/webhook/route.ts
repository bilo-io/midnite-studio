import { billingStore, billingStripe, planForPrice } from '../../../../billing/deps';
import { makeStripeWebhookHandler } from '../../../../billing/webhook';

// Not rate-limited: Stripe's retries come from a handful of shared IPs, and an
// unsigned request is refused before it reads anything.

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = makeStripeWebhookHandler({ stripe: billingStripe, store: billingStore, planForPrice });
