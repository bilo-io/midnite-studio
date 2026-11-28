/**
 * The schema-driven inspector's pure half (Phase 142 Theme B): what a typed field currently holds across a selection,
 * whether a value is acceptable (an out-of-range value is kept and flagged, never refused), and the Tiled property a
 * raw control value becomes.
 */
import { fieldTiledType, type GameEntityField } from '@midnite/studio-shared';

import type { LevelObject, LevelProperty } from './level-edit-model';

export const fieldLabel = (f: GameEntityField): string => f.label ?? f.name;

const valueOf = (o: Pick<LevelObject, 'properties'>, name: string): unknown => o.properties?.find((p) => p.name === name)?.value;

/** A field's value over several objects: the shared value, or `mixed` when they differ (shown as an em dash). */
export function sharedValue(objects: readonly LevelObject[], field: GameEntityField): { mixed: boolean; value: unknown } {
  const values = objects.map((o) => valueOf(o, field.name));
  const first = values[0];
  return values.every((v) => v === first) ? { mixed: false, value: first } : { mixed: true, value: undefined };
}

/** The inline problem with `value` for `field`, or `null`. The value is stored regardless. */
export function fieldIssue(field: GameEntityField, value: unknown): string | null {
  const empty = value === undefined || value === null || value === '' || (value === 0 && field.kind === 'link');
  if (empty) return 'required' in field && field.required ? `${field.name} is required` : null;
  switch (field.kind) {
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return `${field.name} must be a number`;
      if (field.integer && !Number.isInteger(value)) return `${field.name} must be a whole number`;
      if (field.min !== undefined && value < field.min) return `${field.name} must be at least ${field.min}`;
      if (field.max !== undefined && value > field.max) return `${field.name} must be at most ${field.max}`;
      return null;
    }
    case 'enum':
      return field.options.includes(String(value)) ? null : `${field.name} must be one of ${field.options.join(', ')}`;
    case 'string':
      return typeof value === 'string' && value.length > field.maxLength ? `${field.name} must be at most ${field.maxLength} characters` : null;
    default:
      return null;
  }
}

/** The property a raw control value writes, or `null` to remove it (an empty value, or text that is not a number). */
export function propertyFor(field: GameEntityField, raw: string | number | boolean): LevelProperty | null {
  const type = fieldTiledType(field);
  if (field.kind === 'bool') return { name: field.name, type, value: raw === true || raw === 'true' };
  if (raw === '' || raw === null) return null;
  if (field.kind === 'number') {
    const n = typeof raw === 'number' ? raw : Number(raw);
    return Number.isFinite(n) ? { name: field.name, type, value: field.integer ? Math.trunc(n) : n } : null;
  }
  if (field.kind === 'link') {
    const n = Number(raw);
    return Number.isInteger(n) && n > 0 ? { name: field.name, type, value: n } : null;
  }
  return { name: field.name, type, value: String(raw) };
}
