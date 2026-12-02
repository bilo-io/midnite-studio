import type { LevelDiff } from '@midnite/studio-shared';

import { copySelection, pasteClipboard } from './level-clipboard';
import type { EditLevel, EditState, ObjectRef } from './level-edit-model';

/**
 * The History panel's pure side (Phase 145 Theme C): which objects a diff lets the user copy back, and the paste that
 * brings them into the open level as one undo step.
 */
export type CopyCandidate = { id: number; label: string; kind: 'removed' | 'moved' | 'changed' };

/** The objects worth copying from the old version: gone since, moved since, or changed since. */
export function copyCandidates(diff: LevelDiff): CopyCandidate[] {
  const label = (o: { name: string; type: string; id: number }): string => o.name || o.type || `#${o.id}`;
  return [
    ...diff.objects.removed.map((o): CopyCandidate => ({ id: o.id, label: label(o), kind: 'removed' })),
    ...diff.objects.moved.map((o): CopyCandidate => ({ id: o.id, label: label(o), kind: 'moved' })),
    ...diff.objects.changed.map((o): CopyCandidate => ({ id: o.id, label: label(o), kind: 'changed' })),
  ];
}

/**
 * Copy objects `ids` of `old` into the first object layer of `state`, at the positions they had, as one undo step
 * (`insertObjects` pushes one history entry). Links between the copied objects are re-pointed; ids are fresh, so a
 * copy never replaces the object it came from. Nothing found, no object layer, or another dimension: `state` unchanged.
 */
export function copyFromHistory(state: EditState, old: EditLevel, ids: readonly number[], layerId: number): EditState {
  const refs: ObjectRef[] = [];
  for (const layer of old.layers) for (const o of layer.objects ?? []) if (ids.includes(o.id)) refs.push({ layerId: layer.id ?? 0, objectId: o.id });
  if (refs.length === 0) return state;
  const clip = copySelection({ ...state, level: old, selected: refs } as EditState);
  if (!clip) return state;
  return pasteClipboard(state, clip, layerId, clip.origin);
}
