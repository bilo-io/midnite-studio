import type { SecurityFinding } from '@midnite/studio-shared';

import { createGuardFinding, type GuardCheck } from '../check';

export const SECRETS_IN_HISTORY_CHECK_ID = 'secrets-in-history';

/** One secret-shaped line a commit added. Carries the masked form (first and last four characters) only. */
export interface HistorySecret {
  repo: string;
  commit: string;
  file: string;
  line: number;
  pattern: string;
  masked: string;
}

const COMMITS_LISTED = 5;

/**
 * Theme D's opt-in deeper pass: a secret a commit in an open repo's recent history added. One `high` finding per
 * (repo, file, pattern kind), listing the commits (short SHAs) and the masked value so the user can tell which
 * credential to rotate. Rotating is the fix: rewriting history does not un-leak a secret that was pushed or cloned.
 * The check only runs when the composer's "Secrets in git history" switch is on (the input has no resolver
 * otherwise).
 */
export const secretsInHistoryCheck: GuardCheck = {
  id: SECRETS_IN_HISTORY_CHECK_ID,
  title: 'Secrets in git history',
  category: 'secret',
  needs: ['historySecrets'],
  run(raw): SecurityFinding[] {
    const hits = (raw as { historySecrets?: HistorySecret[] }).historySecrets ?? [];
    const byKey = new Map<string, HistorySecret[]>();
    for (const h of hits) {
      const key = `${h.repo}:${h.file}:${h.pattern}`;
      byKey.set(key, [...(byKey.get(key) ?? []), h]);
    }
    return [...byKey.entries()].map(([key, group]) => {
      const first = group[0]!;
      const commits = [...new Set(group.map((g) => g.commit))];
      const shown = commits.slice(0, COMMITS_LISTED).map((c) => c.slice(0, 10));
      const more = commits.length > COMMITS_LISTED ? ` and ${commits.length - COMMITS_LISTED} more` : '';
      const masked = [...new Set(group.map((g) => g.masked))].slice(0, 3).join(', ');
      return createGuardFinding({
        check: secretsInHistoryCheck,
        subject: key,
        severity: 'high',
        title: `${first.pattern} in the history of ${first.file}`,
        detail: `Commit ${shown.join(', ')}${more} added a ${first.pattern} (${masked}) to ${first.file}. Anyone with a clone has it, so rotate the credential at its provider; rewriting history does not take it back.`,
        evidence: [
          { kind: 'path', path: `${first.repo}/${first.file}` },
          ...commits.slice(0, COMMITS_LISTED).map((c) => ({ kind: 'hash' as const, algorithm: 'sha1' as const, value: c })),
        ],
      });
    });
  },
};
