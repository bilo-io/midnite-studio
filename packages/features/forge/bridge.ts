import type { MidniteStudioBridge } from '@midnite/studio-shared';
import { CHANNELS, EVENT_CHANNELS } from '@midnite/studio-shared/ipc/channels';

/**
 * The forge feature's preload half (Phase 119 Theme C): `window.midniteStudio.forge`, `.forgeAccounts` and
 * `.forgeProject`, written once over the same channels the feature's main half registers. Midnite Git's
 * preload wires it with one line; Studio's own preload predates it and still spells the three groups inline.
 * Channel names come by source path, so the shared barrel's zod schemas stay out of the preload.
 */
export type ForgeBridgeSlice = {
  call<Req, Res>(channel: string, req?: Req): Promise<Res>;
  send(channel: string, req?: unknown): void;
  subscribe<T>(channel: string, handler: (payload: T) => void): () => void;
};

export type ForgeBridge = Pick<MidniteStudioBridge, 'forge' | 'forgeAccounts' | 'forgeProject'>;

export function createForgeBridge({ call, send, subscribe }: ForgeBridgeSlice): ForgeBridge {
  return {
    forge: {
      cliStatus: () => call(CHANNELS.forgeCliStatus),
      runs: (req) => call(CHANNELS.forgeRuns, req),
      pulls: (req) => call(CHANNELS.forgePulls, req),
      issues: (req) => call(CHANNELS.forgeIssues, req),
      issueDetail: (req) => call(CHANNELS.forgeIssueDetail, req),
      issueComments: (req) => call(CHANNELS.forgeIssueComments, req),
      issueComment: (req) => call(CHANNELS.forgeIssueComment, req),
      issueSetState: (req) => call(CHANNELS.forgeIssueSetState, req),
      issueCreate: (req) => call(CHANNELS.forgeIssueCreate, req),
      issueEdit: (req) => call(CHANNELS.forgeIssueEdit, req),
      issueDelete: (req) => call(CHANNELS.forgeIssueDelete, req),
      issuesLink: (req) => call(CHANNELS.forgeIssuesLink, req),
      issuesUnlink: (req) => call(CHANNELS.forgeIssuesUnlink, req),
      runDetail: (req) => call(CHANNELS.forgeRunDetail, req),
      runLog: (req) => call(CHANNELS.forgeRunLog, req),
      workflows: (req) => call(CHANNELS.forgeWorkflows, req),
      commitRuns: (req) => call(CHANNELS.forgeCommitRuns, req),
      pullDetail: (req) => call(CHANNELS.forgePullDetail, req),
      pullFiles: (req) => call(CHANNELS.forgePullFiles, req),
      pullComments: (req) => call(CHANNELS.forgePullComments, req),
      pullThreads: (req) => call(CHANNELS.forgePullThreads, req),
      reviewComment: (req) => call(CHANNELS.forgeReviewComment, req),
      reviewReply: (req) => call(CHANNELS.forgeReviewReply, req),
      resolveThread: (req) => call(CHANNELS.forgeResolveThread, req),
      pullReview: (req) => call(CHANNELS.forgePullReview, req),
      pullComment: (req) => call(CHANNELS.forgePullComment, req),
      pullMerge: (req) => call(CHANNELS.forgePullMerge, req),
      pullRequestReview: (req) => call(CHANNELS.forgePullRequestReview, req),
      pullReady: (req) => call(CHANNELS.forgePullReady, req),
      runRerun: (req) => call(CHANNELS.forgeRunRerun, req),
      subscribe: (req) => send(CHANNELS.forgeSubscribe, req),
      unsubscribe: (req) => send(CHANNELS.forgeUnsubscribe, req),
      onChanged: (handler) => subscribe(EVENT_CHANNELS.forgeChanged, handler),
    },
    forgeAccounts: {
      list: (req) => call(CHANNELS.forgeAccounts, req),
      add: (req) => call(CHANNELS.forgeAccountAdd, req),
      remove: (req) => call(CHANNELS.forgeAccountRemove, req),
      switch: (req) => call(CHANNELS.forgeAccountSwitch, req),
      capabilities: (req) => call(CHANNELS.forgeCapabilities, req),
      reachableRepos: (req) => call(CHANNELS.forgeAccountReachableRepos, req),
    },
    forgeProject: {
      list: (req) => call(CHANNELS.forgeProjectList, req),
      fields: (req) => call(CHANNELS.forgeProjectFields, req),
      items: (req) => call(CHANNELS.forgeProjectItems, req),
      // No main handler exists for either yet — Theme E (`gh-project-write.ts`)
      // is what answers them. Wired here anyway because the bridge type (Theme
      // A) mandates the whole group; calling one before Theme E lands rejects
      // with "no handler registered", same as any other unimplemented channel.
      setField: (req) => call(CHANNELS.forgeProjectSetField, req),
      addItem: (req) => call(CHANNELS.forgeProjectAddItem, req),
      clearField: (req) => call(CHANNELS.forgeProjectClearField, req),
      create: (req) => call(CHANNELS.forgeProjectCreate, req),
      edit: (req) => call(CHANNELS.forgeProjectEdit, req),
      delete: (req) => call(CHANNELS.forgeProjectDelete, req),
      addDraftItem: (req) => call(CHANNELS.forgeProjectAddDraftItem, req),
      removeItem: (req) => call(CHANNELS.forgeProjectRemoveItem, req),
    },
  };
}
