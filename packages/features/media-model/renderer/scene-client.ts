import type { ModelSpec } from '@midnite/studio-shared';

import type { SceneRequest, SceneResponse } from './scene-protocol';
import { computeEditorScene, needsOffThreadBuild, type EditorScene } from './spec-geometry';

/** The slice of a Worker the client uses, so tests hand it a fake. */
export type ScenePort = {
  postMessage: (message: SceneRequest) => void;
  onmessage: ((event: { data: SceneResponse }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  terminate: () => void;
};

/** A build that a newer one replaced (or that was cancelled). Callers ignore it. */
export class SceneSuperseded extends Error {
  constructor() {
    super('The scene build was superseded.');
    this.name = 'SceneSuperseded';
  }
}

/**
 * Builds editor scenes off the main thread when it matters, and inline otherwise. Only the latest
 * request is live: asking for a new scene rejects the previous one with `SceneSuperseded`, and a late
 * reply for a stale id is dropped, so a slow boolean on an old spec can never overwrite a newer scene.
 * With no `spawn` (vitest, node, a failed worker start) everything builds inline with the same function the
 * worker runs, so the result is identical either way.
 */
export class SceneClient {
  private port: ScenePort | null = null;
  private nextId = 0;
  private live: { id: number; resolve: (scene: EditorScene) => void; reject: (error: Error) => void; spec: ModelSpec } | null = null;

  constructor(private readonly spawn: (() => ScenePort) | null) {}

  build(spec: ModelSpec): Promise<EditorScene> {
    this.cancel();
    if (!this.spawn || !needsOffThreadBuild(spec)) return Promise.resolve().then(() => computeEditorScene(spec));
    const port = this.ensurePort();
    if (!port) return Promise.resolve().then(() => computeEditorScene(spec));
    const id = ++this.nextId;
    return new Promise<EditorScene>((resolve, reject) => {
      this.live = { id, resolve, reject, spec };
      port.postMessage({ type: 'build', id, spec });
    });
  }

  /** Rejects the in-flight build (if any); its worker result, when it arrives, is dropped. */
  cancel(): void {
    const live = this.live;
    this.live = null;
    live?.reject(new SceneSuperseded());
  }

  dispose(): void {
    this.cancel();
    this.port?.terminate();
    this.port = null;
  }

  private ensurePort(): ScenePort | null {
    if (this.port) return this.port;
    try {
      const port = this.spawn!();
      port.onmessage = (event) => this.onMessage(event.data);
      port.onerror = () => this.onWorkerError();
      this.port = port;
      return port;
    } catch {
      return null;
    }
  }

  private onMessage(message: SceneResponse): void {
    const live = this.live;
    if (!live || live.id !== message.id) return; // stale
    this.live = null;
    if (message.type === 'built') live.resolve(message.scene);
    else live.reject(new Error(message.message));
  }

  /** The worker died: drop it and finish the in-flight build inline, so the editor never hangs. */
  private onWorkerError(): void {
    this.port?.terminate();
    this.port = null;
    const live = this.live;
    this.live = null;
    if (!live) return;
    try {
      live.resolve(computeEditorScene(live.spec));
    } catch (error) {
      live.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }
}
