import type { ModelSpec } from '@midnite/studio-shared';

import type { EditorScene } from './spec-geometry';

/** Messages between the Models editor and its scene worker (Phase 99 Theme I: CSG off the main thread). */
export type SceneRequest = { type: 'build'; id: number; spec: ModelSpec };
export type SceneResponse = { type: 'built'; id: number; scene: EditorScene } | { type: 'failed'; id: number; message: string };
