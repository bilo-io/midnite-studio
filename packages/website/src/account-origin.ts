import { MIDNITE_SERVER_ORIGIN } from '@midnite/studio-shared/server-origin';

/**
 * Midnyte Accounts (Phase 156 Theme D): where the header's **Sign in** and **Create account** links and
 * the pricing page's CTAs go. Taken from `shared` by source path, the way `site-origin.ts` takes the
 * installer URL, so the site and the apps can never send a visitor to two different account servers.
 * The site never imports `packages/server`.
 */
export const ACCOUNT_ORIGIN: string = MIDNITE_SERVER_ORIGIN.replace(/\/+$/, '');

export const accountLoginUrl = (): string => `${ACCOUNT_ORIGIN}/login`;

/** `/signup`, optionally preselecting a paid plan: `/signup?plan=pro|team`. */
export const accountSignupUrl = (plan?: 'pro' | 'team'): string =>
  `${ACCOUNT_ORIGIN}/signup${plan ? `?plan=${plan}` : ''}`;
