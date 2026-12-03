// vitest/jsdom: the worker protocol is driven through a fake port; no real Worker is needed.
import { ModelSpecSchema, type ModelPartInput } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import { SceneClient, SceneSuperseded, type ScenePort } from './scene-client';
import { createSceneHost } from './scene-host';
import type { SceneRequest, SceneResponse } from './scene-protocol';
import { computeEditorScene, needsOffThreadBuild } from './spec-geometry';

const spec = (...parts: ModelPartInput[]) => ModelSpecSchema.parse({ parts });
const plain = spec({ shape: 'box', size: [1, 1, 1] });
const boolean = (r: number) => spec({ shape: 'box', size: [2, 2, 2] }, { shape: 'sphere', radius: r, position: [1, 1, 1], op: 'subtract' });

/** A port whose replies the test releases by hand, in any order. */
class FakePort implements ScenePort {
  onmessage: ScenePort['onmessage'] = null;
  onerror: ScenePort['onerror'] = null;
  terminated = false;
  requests: SceneRequest[] = [];
  private readonly host = createSceneHost((m) => this.replies.push(m));
  replies: SceneResponse[] = [];
  postMessage(message: SceneRequest): void {
    this.requests.push(message);
  }
  /** Runs the worker's logic on request `i` and delivers the reply. */
  deliver(i: number): void {
    this.replies = [];
    this.host(this.requests[i]!);
    this.onmessage?.({ data: this.replies[0]! });
  }
  terminate(): void {
    this.terminated = true;
  }
}

describe('needsOffThreadBuild', () => {
  it('is true only for a design with a boolean', () => {
    expect(needsOffThreadBuild(plain)).toBe(false);
    expect(needsOffThreadBuild(boolean(0.8))).toBe(true);
  });
});

describe('the scene host', () => {
  it('replies with exactly what the inline build returns', () => {
    const s = boolean(0.8);
    const out: SceneResponse[] = [];
    createSceneHost((m) => out.push(m))({ type: 'build', id: 7, spec: s });
    expect(out).toEqual([{ type: 'built', id: 7, scene: computeEditorScene(s) }]);
  });

  it('reports a build error as a failed message, never a throw', () => {
    const out: SceneResponse[] = [];
    createSceneHost((m) => out.push(m))({ type: 'build', id: 1, spec: null as never });
    expect(out[0]).toMatchObject({ type: 'failed', id: 1 });
  });
});

describe('the scene client', () => {
  it('builds inline with no worker, identical to the worker result', async () => {
    const s = boolean(0.8);
    expect(await new SceneClient(null).build(s)).toEqual(computeEditorScene(s));
  });

  it('builds a design without booleans inline even when a worker exists', async () => {
    const port = new FakePort();
    const client = new SceneClient(() => port);
    expect(await client.build(plain)).toEqual(computeEditorScene(plain));
    expect(port.requests).toHaveLength(0);
  });

  it('sends a boolean design to the worker and resolves with its scene', async () => {
    const port = new FakePort();
    const client = new SceneClient(() => port);
    const s = boolean(0.8);
    const pending = client.build(s);
    expect(port.requests).toHaveLength(1);
    port.deliver(0);
    expect(await pending).toEqual(computeEditorScene(s));
  });

  it('cancels a stale job when a newer spec arrives, and drops its late reply', async () => {
    const port = new FakePort();
    const client = new SceneClient(() => port);
    const stale = client.build(boolean(0.5));
    const fresh = client.build(boolean(0.9));
    await expect(stale).rejects.toBeInstanceOf(SceneSuperseded);
    port.deliver(0); // the stale reply arrives late and is ignored
    port.deliver(1);
    expect(await fresh).toEqual(computeEditorScene(boolean(0.9)));
  });

  it('finishes inline when the worker dies, and starts a fresh one next time', async () => {
    const ports: FakePort[] = [];
    const client = new SceneClient(() => {
      const p = new FakePort();
      ports.push(p);
      return p;
    });
    const s = boolean(0.8);
    const pending = client.build(s);
    ports[0]!.onerror?.(new Error('boom'));
    expect(await pending).toEqual(computeEditorScene(s));
    expect(ports[0]!.terminated).toBe(true);
    void client.build(boolean(0.7));
    expect(ports).toHaveLength(2);
  });

  it('falls back inline when the worker cannot start', async () => {
    const client = new SceneClient(() => {
      throw new Error('no worker');
    });
    const s = boolean(0.8);
    expect(await client.build(s)).toEqual(computeEditorScene(s));
  });

  it('dispose cancels and terminates', async () => {
    const port = new FakePort();
    const client = new SceneClient(() => port);
    const pending = client.build(boolean(0.8));
    client.dispose();
    await expect(pending).rejects.toBeInstanceOf(SceneSuperseded);
    expect(port.terminated).toBe(true);
  });
});
