'use server';

import { PLAN_IDS, SUBSCRIPTION_STATUSES } from '@midnite/studio-shared/account';
import { SubscriptionOverrideRequestSchema } from '@midnite/studio-shared/admin';
import { revalidatePath } from 'next/cache';

import { orSignOut, requireAdmin } from '../../../lib/session';

export interface OverrideState {
  error: string | null;
  done?: string;
}

/** The Override plan form: a plan, a status and a required reason, optionally an end date and "cancel at Stripe". */
export async function overrideAction(_previous: OverrideState, form: FormData): Promise<OverrideState> {
  const tenantId = String(form.get('tenantId') ?? '');
  const endDate = String(form.get('endDate') ?? '');
  const parsed = SubscriptionOverrideRequestSchema.safeParse({
    planId: form.get('planId'),
    status: form.get('status'),
    statusReason: String(form.get('statusReason') ?? ''),
    endDate: endDate ? new Date(`${endDate}T23:59:59Z`).toISOString() : null,
    cancelStripe: form.get('cancelStripe') === 'on',
  });
  if (!parsed.success) {
    return { error: `Choose a plan (${PLAN_IDS.join(', ')}), a status (${SUBSCRIPTION_STATUSES.join(', ')}) and give a reason.` };
  }
  const { api } = await requireAdmin();
  const result = orSignOut(await api.overrideSubscription(tenantId, parsed.data));
  if (!result.ok) return { error: result.message };
  revalidatePath(`/tenants/${tenantId}`);
  return { error: null, done: `Now ${result.data.planId} · ${result.data.status}.` };
}
