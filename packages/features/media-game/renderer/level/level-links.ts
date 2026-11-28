/**
 * Links between level objects (Phase 142 Theme C). A link is a Tiled `object` property whose value is the target's
 * object id; `0` is Tiled's "no object" and is never a link. Pure over {@link EditState}, so the link tool, the
 * inspector's picker and the tests share one set of rules.
 */
import { entitySchemaFor, type GameEntityField, type GameEntityType, type GameManifest } from '@midnite/studio-shared';

import { findObject, setPropertyOn, type EditLevel, type EditState, type LevelObject, type ObjectRef } from './level-edit-model';

export type LevelLink = { from: ObjectRef; field: string; to: number };

/** Every `object` property in the level that points at something (value 0 is "no object"). */
export function levelLinks(level: EditLevel): LevelLink[] {
  const out: LevelLink[] = [];
  for (const layer of level.layers) {
    for (const o of layer.objects ?? []) {
      for (const p of o.properties ?? []) {
        if (p.type === 'object' && typeof p.value === 'number' && p.value !== 0) out.push({ from: { layerId: layer.id ?? 0, objectId: o.id }, field: p.name, to: p.value });
      }
    }
  }
  return out;
}

const typeOf = (o: Pick<LevelObject, 'type' | 'class'>): string => o.type || o.class || '';

type LinkField = Extract<GameEntityField, { kind: 'link' }>;

/** The link fields of `source`'s schema that accept a target of `target`'s type. */
export function matchingLinkFields(manifest: Pick<GameManifest, 'entityTypes'> | null | undefined, source: LevelObject, target: LevelObject): LinkField[] {
  const schema: GameEntityType | null = entitySchemaFor(manifest, typeOf(source));
  return (schema?.fields ?? []).filter((f): f is LinkField => f.kind === 'link' && (!f.targetTypes?.length || f.targetTypes.includes(typeOf(target))));
}

/** Point `from`'s `field` at object `to` (or clear it with `null`), as one undo step. */
export function setLink(state: EditState, from: ObjectRef, field: string, to: number | null): EditState {
  if (to !== null && !findAny(state.level, to)) return state;
  return setPropertyOn(state, [from], field, to === null ? null : { name: field, type: 'object', value: to });
}

/** Every object in the level as a ref, for the link picker and drag hit-tests. */
export function findAny(level: EditLevel, objectId: number): { ref: ObjectRef; object: LevelObject } | null {
  for (const layer of level.layers) {
    const object = layer.objects?.find((o) => o.id === objectId);
    if (object) return { ref: { layerId: layer.id ?? 0, objectId }, object };
  }
  return null;
}

/** Objects a link field may target, in layer order, excluding the object itself. */
export function linkTargets(level: EditLevel, field: LinkField, self: number): LevelObject[] {
  const out: LevelObject[] = [];
  for (const layer of level.layers) for (const o of layer.objects ?? []) if (o.id !== self && (!field.targetTypes?.length || field.targetTypes.includes(typeOf(o)))) out.push(o);
  return out;
}

/** What a drag from `from` onto `to` should do: one field sets it, several ask, none notifies. */
export type LinkDrop = { kind: 'set'; field: string } | { kind: 'choose'; fields: string[] } | { kind: 'none'; message: string };

export function linkDrop(manifest: Pick<GameManifest, 'entityTypes'> | null | undefined, level: EditLevel, from: ObjectRef, to: ObjectRef): LinkDrop {
  const a = findObject(level, from);
  const b = findObject(level, to);
  if (!a || !b || (from.layerId === to.layerId && from.objectId === to.objectId)) return { kind: 'none', message: 'Drop on a different object to link it' };
  const fields = matchingLinkFields(manifest, a, b).map((f) => f.name);
  if (fields.length === 1) return { kind: 'set', field: fields[0]! };
  if (fields.length > 1) return { kind: 'choose', fields };
  return { kind: 'none', message: `${typeOf(a) || 'This object'} has no link field for ${typeOf(b) || 'that object'}` };
}
