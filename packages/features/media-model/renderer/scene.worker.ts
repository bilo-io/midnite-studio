import { createSceneHost } from './scene-host';
import type { SceneRequest, SceneResponse } from './scene-protocol';

/** The scene worker (Phase 99 Theme I): `scene-host.ts` bound to the worker's global scope. */
// Typed structurally rather than with `lib: webworker`, which would retype the whole app's globals.
const scope = self as unknown as {
  postMessage: (message: SceneResponse) => void;
  onmessage: ((event: MessageEvent<SceneRequest>) => void) | null;
};

const host = createSceneHost((message) => scope.postMessage(message));
scope.onmessage = (event) => host(event.data);
