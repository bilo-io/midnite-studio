// @vitest-environment node
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { setDiskRedactionSecrets } from '@midnite/studio-runtime';
import { describe, expect, it } from 'vitest';

import { MAX_STORED_WORKFLOW_RUNS_PER_WORKFLOW, type WorkflowRun } from '@midnite/studio-shared';

import { createWorkflowRunsStore, parseStoredRuns, trimRunsPerWorkflow } from './workflow-runs-store';
import { parseStoredWorkflows } from './workflows-store';

function workflowEntry(id: string): unknown {
  return {
    id,
    name: id,
    nodes: [
      {
        id: 'a',
        label: 'Call',
        x: 0,
        y: 0,
        kind: 'http',
        config: { method: 'GET', url: 'http://127.0.0.1/x', headers: {}, params: {}, queryShaped: false },
      },
    ],
    edges: [],
    createdAt: 1,
    updatedAt: 2,
  };
}

function run(id: string, workflowId: string): WorkflowRun {
  return {
    id,
    workflowId,
    workflowName: workflowId,
    status: 'completed',
    nodes: [],
    edges: [],
    startedAt: 1,
  };
}

describe('parseStoredWorkflows', () => {
  it('loads exactly the valid entries, dropping one corrupt without losing the file', () => {
    const loaded = parseStoredWorkflows({
      version: 1,
      workflows: [workflowEntry('a'), { id: 'broken' }, workflowEntry('b'), workflowEntry('c')],
    });
    expect(loaded.map((w) => w.id)).toEqual(['a', 'b', 'c']);
  });

  it('answers empty for anything that is not the expected shape', () => {
    expect(parseStoredWorkflows(null)).toEqual([]);
    expect(parseStoredWorkflows({ workflows: 'nope' })).toEqual([]);
    expect(parseStoredWorkflows([workflowEntry('a')])).toEqual([]);
  });

  it('migrates a legacy condition node\'s outgoing edge onto its `true` port on load (Theme A)', () => {
    const legacy = {
      ...(workflowEntry('w') as Record<string, unknown>),
      nodes: [
        { id: 'c', label: 'Check', x: 0, y: 0, kind: 'condition', config: { left: 'x', op: 'eq', right: '1' } },
        {
          id: 'b',
          label: 'Then',
          x: 0,
          y: 0,
          kind: 'http',
          config: { method: 'GET', url: 'http://127.0.0.1/x', headers: {}, params: {}, queryShaped: false },
        },
      ],
      edges: [{ id: 'e1', from: 'c', to: 'b' }],
    };
    const [loaded] = parseStoredWorkflows({ version: 1, workflows: [legacy] });
    expect(loaded!.edges).toEqual([{ id: 'e1', from: 'c', to: 'b', fromPort: 'true', kind: 'conditional' }]);
  });
});

describe('createWorkflowRunsStore', () => {
  it('scrubs a vault secret out of a run before it reaches disk (Phase 94 H)', async () => {
    const secret = 'q3b7m2x9k4v8n1c5z6a0w7e2r4t9y1u3i5o8p0l2k4j6h8g1f3d5';
    setDiskRedactionSecrets([{ name: 'secrets:k', value: secret, kind: 'vault' }]);
    const dir = await mkdtemp(join(tmpdir(), 'mstudio-workflow-runs-'));
    try {
      const store = createWorkflowRunsStore(dir);
      await store.save([{ ...run('r1', 'w1'), workflowName: `deploy ${secret}` }]);
      const onDisk = await readFile(join(dir, 'workflow-runs.json'), 'utf8');
      expect(onDisk).not.toContain(secret);
      expect(onDisk).toContain('deploy ');
      expect((await store.load()).map((r) => r.id)).toEqual(['r1']);
    } finally {
      setDiskRedactionSecrets([]);
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('parseStoredRuns', () => {
  it('drops one corrupt run rather than the history', () => {
    const loaded = parseStoredRuns({
      version: 1,
      runs: [run('r1', 'w1'), { id: 'r2' }, run('r3', 'w1')],
    });
    expect(loaded.map((r) => r.id)).toEqual(['r1', 'r3']);
  });
});

describe('trimRunsPerWorkflow', () => {
  it('caps each workflow independently, so a busy one cannot evict a quiet one', () => {
    const busy = Array.from({ length: MAX_STORED_WORKFLOW_RUNS_PER_WORKFLOW + 10 }, (_, i) =>
      run(`busy-${i}`, 'busy'),
    );
    const quiet = [run('quiet-0', 'quiet'), run('quiet-1', 'quiet')];
    // Interleaved so the quiet workflow's runs are the OLDEST entries — the
    // ones a single global cap would have thrown away first.
    const trimmed = trimRunsPerWorkflow([...quiet, ...busy]);

    expect(trimmed.filter((r) => r.workflowId === 'quiet')).toHaveLength(2);
    expect(trimmed.filter((r) => r.workflowId === 'busy')).toHaveLength(
      MAX_STORED_WORKFLOW_RUNS_PER_WORKFLOW,
    );
  });

  it('keeps the newest of each workflow, in the original order', () => {
    const runs = Array.from({ length: MAX_STORED_WORKFLOW_RUNS_PER_WORKFLOW + 3 }, (_, i) =>
      run(`r${i}`, 'w'),
    );
    const trimmed = trimRunsPerWorkflow(runs);
    expect(trimmed[0]!.id).toBe('r3');
    expect(trimmed.at(-1)!.id).toBe(`r${MAX_STORED_WORKFLOW_RUNS_PER_WORKFLOW + 2}`);
  });
});

describe('trimRunsPerWorkflow with a custom cap (Theme I settings page)', () => {
  it('uses the passed cap instead of the constant', () => {
    const runs = Array.from({ length: 10 }, (_, i) => run(`r${i}`, 'w'));
    expect(trimRunsPerWorkflow(runs, 3)).toHaveLength(3);
    expect(trimRunsPerWorkflow(runs, 3).map((r) => r.id)).toEqual(['r7', 'r8', 'r9']);
  });
});

describe('trimRunsPerWorkflow and a live run', () => {
  it('never evicts a run that is still running', () => {
    const older = Array.from({ length: MAX_STORED_WORKFLOW_RUNS_PER_WORKFLOW + 5 }, (_, i) =>
      run(`old-${i}`, 'w'),
    );
    const live: WorkflowRun = { ...run('live', 'w'), status: 'running' };
    // The live run is the OLDEST entry — exactly the one a positional cap
    // throws away first. The engine reads its run back from the store on every
    // node settle, so evicting it mid-flight makes it vanish from history
    // while its already-launched fetches carry on.
    const trimmed = trimRunsPerWorkflow([live, ...older]);

    expect(trimmed.map((r) => r.id)).toContain('live');
    // It does not consume a slot either: the full history budget still applies
    // to the finished runs.
    expect(trimmed.filter((r) => r.status !== 'running')).toHaveLength(
      MAX_STORED_WORKFLOW_RUNS_PER_WORKFLOW,
    );
  });
});
