import { socialProviders } from '../../auth/auth';
import { getEnv } from '../../env';

/** The OAuth providers this deploy offers; none when the auth env is incomplete. */
export function availableProviders(): ('github' | 'google')[] {
  try {
    return Object.keys(socialProviders(getEnv('auth'))) as ('github' | 'google')[];
  } catch {
    return [];
  }
}
