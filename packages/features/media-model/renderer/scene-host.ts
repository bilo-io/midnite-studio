import type { SceneRequest, SceneResponse } from './scene-protocol';
import { computeEditorScene } from './spec-geometry';

/**
 * The scene worker's logic as a pure function of "post a message": the worker entry binds it to the
 * worker scope, tests bind it to a fake port, and the inline fallback calls `computeEditorScene` directly.
 * It never throws across the boundary: a build error comes back as a `failed` message.
 */
export function createSceneHost(post: (message: SceneResponse) => void): (request: SceneRequest) => void {
  return (request) => {
    try {
      post({ type: 'built', id: request.id, scene: computeEditorScene(request.spec) });
    } catch (error) {
      post({ type: 'failed', id: request.id, message: error instanceof Error ? error.message : String(error) });
    }
  };
}
