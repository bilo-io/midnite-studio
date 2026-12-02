import type { MidniteStudioBridge } from '@midnite/studio-shared';

import type { ContextPorts, PortResult } from './context-collector';

/**
 * {@link ContextPorts} over `window.midniteStudio` — the only way the renderer reaches git-engine (status,
 * diffs, file list, history) and the knowledge graph in main. Adds no channel: every call is one that
 * already exists. A rejected invoke or a failure envelope becomes `{ ok: false, message }`, never a throw.
 */

const HISTORY_TIMEOUT_MS = 10_000;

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
  bridge: Pick<MidniteStudioBridge, 'status' | 'fs' | 'log' | 'knowledge'>,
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
    fileDiff: (path, staged) => safe(async () => ({ ok: true, value: await bridge.status.fileDiff({ repoId, path, staged, ...wt }) })),
    readFile: (path) =>
      safe(async () => {
        const res = await bridge.fs.readFile({ scope: 'repo', repoId, relPath: path });
        if (res.kind === 'text') return { ok: true, value: res.content };
        if (res.kind === 'error') return { ok: false, message: res.message };
        return { ok: false, message: res.kind === 'binary' ? 'binary file' : `file too large (${res.size} bytes)` };
      }),
    history: (limit) =>
      safe(
        () =>
          new Promise<PortResult<import('@midnite/studio-shared').Commit[]>>((resolve) => {
            const requestId = `prompt-ctx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
            const rows: import('@midnite/studio-shared').Commit[] = [];
            const unsubs: Array<() => void> = [];
            let settled = false;
            const finish = (res: PortResult<import('@midnite/studio-shared').Commit[]>): void => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              for (const off of unsubs) off();
              void bridge.log.cancel({ requestId }).catch(() => undefined);
              resolve(res);
            };
            const timer = setTimeout(() => finish({ ok: false, message: 'history timed out' }), HISTORY_TIMEOUT_MS);
            unsubs.push(
              bridge.log.onBatch((e) => {
                if (e.requestId !== requestId) return;
                for (const row of e.rows) if (rows.length < limit) rows.push(row.commit);
                if (rows.length >= limit) finish({ ok: true, value: rows });
              }),
              bridge.log.onDone((e) => {
                if (e.requestId !== requestId) return;
                finish(e.error ? { ok: false, message: e.error } : { ok: true, value: rows });
              }),
            );
            bridge.log.start({ repoId, requestId, limit }).catch((error: unknown) => finish({ ok: false, message: msg(error) }));
          }),
      ),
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
