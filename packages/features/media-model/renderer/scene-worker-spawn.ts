import SceneWorker from './scene.worker?worker&inline';
import type { ScenePort } from './scene-client';

/**
 * Starts the scene worker. Inlined (`?worker&inline`) for the same reason as the sculpt worker (see
 * `sculpt/sculpt-client.ts`): a `file:` worker URL cannot start from the packaged renderer's opaque
 * origin. Kept in its own module, imported lazily by `use-editor-scene.ts`, so the worker bundle stays
 * out of the editor's chunk until a design holds a boolean.
 */
export const spawnSceneWorker = (): ScenePort => new SceneWorker() as unknown as ScenePort;
