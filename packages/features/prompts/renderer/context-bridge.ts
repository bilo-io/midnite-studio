import type { MidniteStudioBridge } from '@midnite/studio-shared';

import type { ContextPorts, PortResult } from './context-collector';

/**
 * {@link ContextPorts} over `window.midniteStudio` — the only way the renderer reaches git-engine (status,
 * diffs, file list, history) and the knowledge graph in main. History is the one-shot `prompts.history` read, never the log
 * stream (single per window, so a second reader would cancel the graph view's). A rejected invoke or a failure envelope becomes `{ ok: false, message }`, never a throw.
 */

const msg = (error: unknown): string => (error instanceof Error ? error.message : String(error));

async function safe<T>(run: () => Promise<PortResult<T>>): Promise<PortResult<T>> {
  try {
    return await run();
  } catch (error) {
    return { ok: false, message: msg(error) };
  }
}

type KnowledgeFailure = { ok: false; kind: string; message?: string };
const knowledgeMessage = (f: KnowledgeFailure): string =>
  f.kind === 'absent' ? 'this repository has no graphify-out/graph.json' : (f.message ?? f.kind);

export function createBridgeContextPorts(
  bridge: Pick<MidniteStudioBridge, 'status' | 'fs' | 'prompts' | 'knowledge'>,
  repoId: string,
  worktreePath?: string,
): ContextPorts {
  const wt = worktreePath === undefined ? {} : { worktreePath };
  return {
    listFiles: () =>
      safe(async () => {
        const res = await bridge.fs.listFiles({ repoId, ...wt });
        return res.ok ? { ok: true, value: { files: res.files, truncated: res.truncated } } : { ok: false, message: res.message };
      }),
    status: () => safe(async () => ({ ok: true, value: await bridge.status.get({ repoId, ...wt }) })),
    fileDiff: (path, staged, oldPath) =>
      safe(async () => ({ ok: true, value: await bridge.status.fileDiff({ repoId, path, staged, ...(oldPath ? { oldPath } : {}), ...wt }) })),
    readFile: (path) =>
      safe(async () => {
        const res = await bridge.fs.readFile({ scope: 'repo', repoId, relPath: path, ...wt });
        if (res.kind === 'text') return { ok: true, value: res.content };
        if (res.kind === 'error') return { ok: false, message: res.message };
        return { ok: false, message: res.kind === 'binary' ? 'binary file' : `file too large (${res.size} bytes)` };
      }),
    history: (limit) =>
      safe(async () => {
        const res = await bridge.prompts.history({ repoId, limit, ...wt });
        return res.ok ? { ok: true, value: res.value.commits } : { ok: false, message: 'message' in res ? res.message : `history refused (${res.kind})` };
      }),
    graph: () =>
      safe(async () => {
        const res = await bridge.knowledge.getGraph({ repoId });
        return res.ok ? { ok: true, value: res.value } : { ok: false, message: knowledgeMessage(res as KnowledgeFailure) };
      }),
    nodeDetail: (nodeId) =>
      safe(async () => {
        const res = await bridge.knowledge.getNodeDetail({ repoId, nodeId });
        return res.ok ? { ok: true, value: res.value } : { ok: false, message: knowledgeMessage(res as KnowledgeFailure) };
      }),
  };
}
