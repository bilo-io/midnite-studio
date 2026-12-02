import { capabilitiesFor, type Forge, type ForgeAccount } from '@midnite/studio-shared';

import type { ForgeAdapter } from '../adapter';
import { whoami as whoamiFor } from '../whoami';
import { forgeAccountToken } from '../forge-accounts';
import { forgejoCliStatus } from './forgejo-client';
import {
  issueComments,
  issueDetail,
  listIssues,
  listPulls,
  listRuns,
  listRunsForCommit,
  listWorkflows,
  pullComments,
  pullDetail,
  pullFiles,
  pullThreads,
  runDetail,
  runLog,
} from './forgejo-reads';
import {
  commentOn,
  createIssue,
  createRepo,
  deleteIssue,
  editIssue,
  setIssueState,
  unsupportedLink,
  unsupportedProjectWrite,
  unsupportedWrite,
} from './forgejo-writes';

/**
 * Forgejo's `ForgeAdapter` (Phase 119 Theme F), over the Gitea-compatible
 * `/api/v1`. Bound to one account, like every HTTP-backed adapter. This first
 * slice reads identity, PRs, issues, commit statuses and comments, and writes
 * comments and issue CRUD; the rest answers with the normal error envelope.
 */
export function createForgejoAdapter(account: ForgeAccount | null): ForgeAdapter {
  const noBoards = async () => ({ cli: await forgejoCliStatus(account), error: null, kind: 'ok' as const });
  return {
    kind: 'forgejo',

    listRuns: (forge, options) => listRuns(forge, account, options),
    listRunsForCommit: (forge, sha) => listRunsForCommit(forge, account, sha),
    runDetail: (forge) => runDetail(forge, account),
    runLog: (forge) => runLog(forge, account),
    listWorkflows: (forge) => listWorkflows(forge, account),

    listPulls: (forge, options) => listPulls(forge, account, options),
    pullDetail: (forge, number) => pullDetail(forge, account, number),
    pullFiles: (forge, number) => pullFiles(forge, account, number),
    pullComments: (forge, number) => pullComments(forge, account, number),
    pullThreads: (forge) => pullThreads(forge, account),

    listIssues: (forge, options) => listIssues(forge, account, options),
    issueDetail: (forge, number) => issueDetail(forge, account, number),
    issueComments: (forge, number) => issueComments(forge, account, number),

    listBoards: async () => ({ ...(await noBoards()), projects: [] }),
    boardFields: async () => ({ ...(await noBoards()), fields: [] }),
    boardItems: async () => ({ ...(await noBoards()), items: [], nextCursor: null }),

    addReviewComment: () => unsupportedWrite(account, 'Inline review comments'),
    replyToReviewComment: () => unsupportedWrite(account, 'Review replies'),
    setThreadResolved: () => unsupportedWrite(account, 'Resolving threads'),
    reviewPull: () => unsupportedWrite(account, 'Submitting a review'),
    commentPull: (forge, number, body) => commentOn(forge, account, number, body),
    mergePull: () => unsupportedWrite(account, 'Merging'),
    requestReview: () => unsupportedWrite(account, 'Requesting a review'),
    markReady: () => unsupportedWrite(account, 'Marking ready'),
    rerunChecks: () => unsupportedWrite(account, 'Re-running checks'),

    commentIssue: (forge, number, body) => commentOn(forge, account, number, body),
    setIssueState: (forge, number, state) => setIssueState(forge, account, number, state),
    createRepo: (forge, options) => createRepo(forge, account, options),

    setItemField: () => unsupportedProjectWrite(account),

    createIssue: (forge, request) => createIssue(forge, account, request),
    editIssue: (forge, number, request) => editIssue(forge, account, number, request),
    deleteIssue: (forge, number) => deleteIssue(forge, account, number),

    createProject: () => unsupportedProjectWrite(account),
    editProject: () => unsupportedProjectWrite(account),
    deleteProject: () => unsupportedProjectWrite(account),

    addProjectItem: () => unsupportedProjectWrite(account),
    removeProjectItem: () => unsupportedProjectWrite(account),

    linkIssues: () => unsupportedLink(account),
    unlinkIssues: () => unsupportedLink(account),

    whoami: async (forge: Forge) => {
      if (!account || account.delegated !== null) return null;
      const token = await forgeAccountToken(account);
      if (!token) return null;
      return whoamiFor('forgejo', account.host || forge.host, token);
    },

    capabilities: () => capabilitiesFor('forgejo'),
  };
}
