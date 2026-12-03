import { useEffect, useMemo, useRef, useState } from 'react';
import type { ModelSpec } from '@midnite/studio-shared';

import { SceneClient, SceneSuperseded } from './scene-client';
import { editorScene, needsOffThreadBuild, rememberEditorScene, type EditorScene } from './spec-geometry';

const EMPTY_SCENE: EditorScene = { parts: [], issues: [], stats: { triangles: 0, vertices: 0, parts: 0 } };

/** A client (one worker) per editor, so two editors can never cancel each other's job; inline-only if the worker cannot load. */
const newClient = (): Promise<SceneClient> =>
  import('./scene-worker-spawn').then((m) => new SceneClient(m.spawnSceneWorker)).catch(() => new SceneClient(null));

/**
 * The scene the editor draws for `spec`. A design without booleans is built inline, synchronously, exactly
 * as before. One with booleans is built in the scene worker: the previous scene stays on screen (`building`
 * is true) until the new one lands, and a spec change cancels the stale job. `epoch` is the asset
 * registry's version, so an imported mesh that finishes loading rebuilds.
 */
export function useEditorScene(spec: ModelSpec, epoch: number): { scene: EditorScene; building: boolean } {
  // Without `Worker` (vitest/jsdom, node) the build stays synchronous and inline, byte-identical to the worker's.
  const heavy = typeof Worker !== 'undefined' && needsOffThreadBuild(spec);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the epoch is the registry's version, read inside editorScene
  const inline = useMemo(() => (heavy ? null : editorScene(spec)), [spec, heavy, epoch]);
  const [built, setBuilt] = useState<{ spec: ModelSpec; scene: EditorScene } | null>(null);
  const last = useRef<EditorScene | null>(null);
  const clientRef = useRef<Promise<SceneClient> | null>(null);

  // The worker lives as long as the editor.
  useEffect(
    () => () => {
      void clientRef.current?.then((c) => c.dispose());
      clientRef.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!heavy) return;
    let current = true;
    let client: SceneClient | null = null;
    clientRef.current ??= newClient();
    void clientRef.current.then((c) => {
      if (!current) return;
      client = c;
      c.build(spec).then(
        (scene) => {
          if (!current) return;
          rememberEditorScene(spec, scene);
          setBuilt({ spec, scene });
        },
        (error: unknown) => {
          if (error instanceof SceneSuperseded) return;
          // The worker failed outright: build inline rather than leave the editor blank.
          if (current) setBuilt({ spec, scene: editorScene(spec) });
        },
      );
    });
    return () => {
      current = false;
      client?.cancel();
    };
  }, [spec, heavy, epoch]);

  if (inline) {
    last.current = inline;
    return { scene: inline, building: false };
  }
  if (built && built.spec === spec) {
    last.current = built.scene;
    return { scene: built.scene, building: false };
  }
  // Heavy and not built yet: keep the previous scene (an empty one on the very first build).
  last.current ??= EMPTY_SCENE;
  return { scene: last.current, building: true };
}
