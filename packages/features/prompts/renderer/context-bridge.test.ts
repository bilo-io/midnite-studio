import { describe, expect, it, vi } from 'vitest';

import { createBridgeContextPorts } from './context-bridge';

type Bridge = Parameters<typeof createBridgeContextPorts>[0];

const bridge = (over: Record<string, unknown> = {}): Bridge =>
  ({
    status: { get: vi.fn(async () => ({ branch: { head: 'm' }, entries: [] })), fileDiff: vi.fn(async () => ({ path: 'a' })) },
    fs: {
      listFiles: vi.fn(async () => ({ ok: true, files: ['a'], truncated: false })),
      readFile: vi.fn(async () => ({ kind: 'text', content: 'hi', size: 2 })),
    },
    log: { start: vi.fn(async () => undefined), cancel: vi.fn(async () => undefined), onBatch: vi.fn(() => () => undefined), onDone: vi.fn(() => () => undefined) },
    knowledge: {
      getGraph: vi.fn(async () => ({ ok: false, kind: 'absent' })),
      getNodeDetail: vi.fn(async () => ({ ok: false, kind: 'not-found' })),
    },
    ...over,
  }) as unknown as Bridge;

describe('createBridgeContextPorts', () => {
  it('maps the existing bridge calls', async () => {
    const b = bridge();
    const p = createBridgeContextPorts(b, 'r1', '/wt');
    expect(await p.listFiles()).toEqual({ ok: true, value: { files: ['a'], truncated: false } });
    expect(await p.readFile('a')).toEqual({ ok: true, value: 'hi' });
    await p.fileDiff('a', true);
    expect(b.status.fileDiff).toHaveBeenCalledWith({ repoId: 'r1', path: 'a', staged: true, worktreePath: '/wt' });
    expect(b.fs.readFile).toHaveBeenCalledWith({ scope: 'repo', repoId: 'r1', relPath: 'a', worktreePath: '/wt' });
  });

  it('turns failures and rejections into ok:false', async () => {
    const b = bridge({
      fs: { listFiles: vi.fn(async () => { throw new Error('ipc down'); }), readFile: vi.fn(async () => ({ kind: 'binary', size: 9 })) },
    });
    const p = createBridgeContextPorts(b, 'r1');
    expect(await p.listFiles()).toEqual({ ok: false, message: 'ipc down' });
    expect(await p.readFile('x')).toEqual({ ok: false, message: 'binary file' });
    expect(await p.graph()).toEqual({ ok: false, message: 'this repository has no graphify-out/graph.json' });
  });

  it('reads history through the one-shot prompts.history op, never the log stream', async () => {
    const history = vi.fn(async () => ({ ok: true, value: { commits: [{ sha: '1' }] } }));
    const log = { start: vi.fn(), cancel: vi.fn(), onBatch: vi.fn(), onDone: vi.fn() };
    const b = bridge({ prompts: { history }, log });
    expect(await createBridgeContextPorts(b, 'r1', '/wt').history(5)).toEqual({ ok: true, value: [{ sha: '1' }] });
    expect(history).toHaveBeenCalledWith({ repoId: 'r1', limit: 5, worktreePath: '/wt' });
    expect(log.start).not.toHaveBeenCalled();
  });

  it('reports a refused history, and passes the worktree to readFile and a rename source to fileDiff', async () => {
    const b = bridge({ prompts: { history: vi.fn(async () => ({ ok: false, kind: 'error', message: 'unknown repository' })) } });
    const p = createBridgeContextPorts(b, 'r1', '/wt');
    expect(await p.history(5)).toEqual({ ok: false, message: 'unknown repository' });
    await p.readFile('a');
    expect(b.fs.readFile).toHaveBeenCalledWith({ scope: 'repo', repoId: 'r1', relPath: 'a', worktreePath: '/wt' });
    await p.fileDiff('new', false, 'old');
    expect(b.status.fileDiff).toHaveBeenCalledWith({ repoId: 'r1', path: 'new', staged: false, oldPath: 'old', worktreePath: '/wt' });
  });
});
