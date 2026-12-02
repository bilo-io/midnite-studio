import type { GameManifest, LevelIssue } from '@midnite/studio-shared';
import { useEffect, useRef, useState } from 'react';

import type { EditLevel } from './level-edit-model';
import { PROBLEMS_DEBOUNCE_MS, validateOpenLevel } from './level-problems-model';

type Manifest = Pick<GameManifest, 'entityTypes' | 'perspective' | 'assets'> | null;
const NONE: readonly LevelIssue[] = [];

/**
 * The open level's validation issues, kept off the render path: a change schedules one run
 * {@link PROBLEMS_DEBOUNCE_MS} after the last edit (the first run is deferred a tick), and an
 * unchanged level and manifest cost nothing. `enabled` false drops the work and keeps the last result.
 */
export function useLevelProblems(level: EditLevel, manifest: Manifest, enabled = true, delay = PROBLEMS_DEBOUNCE_MS): readonly LevelIssue[] {
  const [issues, setIssues] = useState<readonly LevelIssue[]>(NONE);
  const ran = useRef<{ level: EditLevel; manifest: Manifest } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const last = ran.current;
    if (last && last.level === level && last.manifest === manifest) return;
    const timer = setTimeout(
      () => {
        ran.current = { level, manifest };
        setIssues(validateOpenLevel(level, manifest));
      },
      last ? delay : 0,
    );
    return () => clearTimeout(timer);
  }, [level, manifest, enabled, delay]);
  return issues;
}
