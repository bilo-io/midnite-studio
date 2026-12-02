import { levelEntityTypes, levelValidateContext, validateLevel, type GameManifest, type LevelIssue, type LevelIssueSeverity } from '@midnite/studio-shared';

import type { EditLevel, ObjectRef } from './level-edit-model';

export const PROBLEM_SEVERITIES: readonly LevelIssueSeverity[] = ['error', 'warning', 'info'];
/** The wait after the last edit before the Problems panel re-validates (Phase 142 Theme G). */
export const PROBLEMS_DEBOUNCE_MS = 300;

/** Validate with the same context `game_level_validate` uses, so the panel and the tool agree. */
export function validateOpenLevel(level: EditLevel, manifest: Pick<GameManifest, 'entityTypes' | 'perspective' | 'assets'> | null): LevelIssue[] {
  const modelAssets = manifest ? manifest.assets.filter((a) => a.kind === 'model').map((a) => a.name) : null;
  return validateLevel(level, levelValidateContext(manifest, level, modelAssets, levelEntityTypes(level)));
}

export const countBySeverity = (issues: readonly LevelIssue[]): Record<LevelIssueSeverity, number> => {
  const out = { error: 0, warning: 0, info: 0 };
  for (const i of issues) out[i.severity] += 1;
  return out;
};

export const filterIssues = (issues: readonly LevelIssue[], shown: ReadonlySet<LevelIssueSeverity>): LevelIssue[] => issues.filter((i) => shown.has(i.severity));

/** The object an issue points at, or null for a level-wide issue (or one whose object is gone). */
export function issueRef(level: EditLevel, issue: LevelIssue): ObjectRef | null {
  if (issue.objectId === undefined) return null;
  const owns = (l: EditLevel['layers'][number]) => l.objects?.some((o) => o.id === issue.objectId) === true;
  const layer = (issue.layerId !== undefined ? level.layers.find((l) => l.id === issue.layerId && owns(l)) : undefined) ?? level.layers.find(owns);
  return layer?.id !== undefined ? { layerId: layer.id, objectId: issue.objectId } : null;
}

/** What Save says after it has written a level that still has errors; null when there is nothing to say. */
export function savedWithErrorsNotice(issues: readonly LevelIssue[]): string | null {
  const errors = issues.filter((i) => i.severity === 'error').length;
  return errors === 0 ? null : `Saved with ${errors} ${errors === 1 ? 'error' : 'errors'} — see Problems`;
}
