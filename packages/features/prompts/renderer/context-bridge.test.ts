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
    expect(b.fs.readFile).toHaveBeenCalledWith({ scope: 'repo', repoId: 'r1', relPath: 'a' });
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

  it('collects history from the log stream up to the limit, then cancels it', async () => {
    let onBatch: (e: { requestId: string; rows: Array<{ commit: { sha: string } }> }) => void = () => undefined;
    const start = vi.fn(async (req: { requestId: string }) => {
      onBatch({ requestId: 'other', rows: [{ commit: { sha: 'ignored' } }] });
      onBatch({ requestId: req.requestId, rows: [{ commit: { sha: '1' } }, { commit: { sha: '2' } }, { commit: { sha: '3' } }] });
    });
    const cancel = vi.fn(async () => undefined);
    const b = bridge({ log: { start, cancel, onBatch: (h: typeof onBatch) => { onBatch = h; return () => undefined; }, onDone: () => () => undefined } });
    const res = await createBridgeContextPorts(b, 'r1').history(2);
    expect(res).toEqual({ ok: true, value: [{ sha: '1' }, { sha: '2' }] });
    expect(cancel).toHaveBeenCalled();
  });

  it('reports a stream error from done', async () => {
    let onDone: (e: { requestId: string; error?: string }) => void = () => undefined;
    const start = vi.fn(async (req: { requestId: string }) => onDone({ requestId: req.requestId, error: 'git died' }));
    const b = bridge({ log: { start, cancel: async () => undefined, onBatch: () => () => undefined, onDone: (h: typeof onDone) => { onDone = h; return () => undefined; } } });
    expect(await createBridgeContextPorts(b, 'r1').history(5)).toEqual({ ok: false, message: 'git died' });
  });
});
