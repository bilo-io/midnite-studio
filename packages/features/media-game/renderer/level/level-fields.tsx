import { type ReactNode } from 'react';

import type { GameEntityField, GameEntityType } from '@midnite/studio-shared';

import type { EditLevel, LevelObject, LevelProperty } from './level-edit-model';
import { fieldIssue, fieldLabel, propertyFor, sharedValue } from './level-fields-model';
import { linkTargets } from './level-links';

const INPUT = 'min-w-0 flex-1 rounded border border-border bg-background px-1.5 py-0.5';
const MIXED = '—';

/**
 * The schema-driven inspector (Phase 142 Theme B): one control per field of the entity type, each writing a typed Tiled
 * property. `objects` is the whole selection of this type; a field they disagree on shows "—", and a write goes to all
 * of them through `onSet` (one undo step in the editor). An out-of-range value is kept and flagged inline.
 */
export function TypedFields({
  objects,
  schema,
  level,
  assets,
  readOnly,
  onSet,
}: {
  objects: readonly LevelObject[];
  schema: GameEntityType;
  level: EditLevel;
  /** This game's asset names by kind, for the `asset` field's picker. */
  assets: Readonly<Record<string, readonly string[]>>;
  readOnly: boolean;
  onSet: (name: string, prop: LevelProperty | null) => void;
}) {
  const primary = objects[objects.length - 1]!;
  return (
    <div className="flex flex-col gap-1.5" data-testid="typed-fields" aria-label={`${schema.label ?? schema.type} fields`}>
      {schema.fields.map((field) => (
        <FieldRow key={field.name} field={field} objects={objects} primary={primary} level={level} assets={assets} readOnly={readOnly} onSet={onSet} />
      ))}
    </div>
  );
}

function FieldRow({ field, objects, primary, level, assets, readOnly, onSet }: { field: GameEntityField; objects: readonly LevelObject[]; primary: LevelObject; level: EditLevel; assets: Readonly<Record<string, readonly string[]>>; readOnly: boolean; onSet: (name: string, prop: LevelProperty | null) => void }) {
  const { mixed, value } = sharedValue(objects, field);
  const issue = mixed ? null : fieldIssue(field, value);
  const label = fieldLabel(field);
  const commit = (raw: string | number | boolean) => onSet(field.name, propertyFor(field, raw));
  const key = `${objects.map((o) => o.id).join(',')}-${field.name}-${mixed ? 'mixed' : String(value)}`;
  const stop = (e: { key: string; currentTarget: HTMLElement; stopPropagation: () => void }) => {
    if (e.key === 'Enter') e.currentTarget.blur();
    e.stopPropagation();
  };
  let control: ReactNode;
  switch (field.kind) {
    case 'number': {
      const bounded = field.min !== undefined && field.max !== undefined;
      control = (
        <>
          {bounded && !mixed ? (
            <input
              aria-label={`${label} slider`}
              type="range"
              min={field.min}
              max={field.max}
              step={field.step ?? (field.integer ? 1 : 'any')}
              defaultValue={typeof value === 'number' ? Math.min(field.max!, Math.max(field.min!, value)) : (field.default ?? field.min)}
              disabled={readOnly}
              className="min-w-0 flex-1"
              onPointerUp={(e) => commit(Number(e.currentTarget.value))}
              onKeyUp={(e) => commit(Number(e.currentTarget.value))}
            />
          ) : null}
          <input
            aria-label={label}
            type="number"
            step={field.step ?? (field.integer ? 1 : 'any')}
            placeholder={mixed ? MIXED : field.default === undefined ? '' : String(field.default)}
            defaultValue={typeof value === 'number' ? String(value) : ''}
            disabled={readOnly}
            className={bounded && !mixed ? 'w-14 rounded border border-border bg-background px-1 py-0.5' : INPUT}
            onKeyDown={stop}
            onBlur={(e) => {
              if (e.target.value !== (typeof value === 'number' ? String(value) : '')) commit(e.target.value);
            }}
          />
        </>
      );
      break;
    }
    case 'bool':
      control = (
        <input
          aria-label={label}
          type="checkbox"
          checked={value === true}
          ref={(el) => {
            if (el) el.indeterminate = mixed;
          }}
          disabled={readOnly}
          onChange={(e) => commit(e.target.checked)}
        />
      );
      break;
    case 'enum':
      control = (
        <select aria-label={label} value={mixed ? '' : String(value ?? field.default ?? '')} disabled={readOnly} className={INPUT} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => commit(e.target.value)}>
          {mixed || value === undefined ? <option value="">{mixed ? MIXED : 'Not set'}</option> : null}
          {field.options.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      );
      break;
    case 'color':
      control = (
        <input aria-label={label} type="color" value={typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : (field.default ?? '#ffffff')} disabled={readOnly} className="h-6 w-10 rounded border border-border bg-background" onChange={(e) => commit(e.target.value)} />
      );
      break;
    case 'asset': {
      const names = assets[field.assetKind] ?? [];
      control = (
        <>
          <input aria-label={label} list={`asset-${field.name}-${primary.id}`} placeholder={mixed ? MIXED : field.assetKind} defaultValue={typeof value === 'string' ? value : ''} disabled={readOnly} className={INPUT} onKeyDown={stop} onBlur={(e) => e.target.value !== (typeof value === 'string' ? value : '') && commit(e.target.value.trim())} />
          <datalist id={`asset-${field.name}-${primary.id}`}>
            {names.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </>
      );
      break;
    }
    case 'link': {
      const targets = linkTargets(level, field, primary.id);
      control = (
        <select aria-label={label} value={mixed ? '' : typeof value === 'number' && value > 0 ? String(value) : ''} disabled={readOnly} className={INPUT} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => commit(e.target.value)}>
          <option value="">{mixed ? MIXED : 'None'}</option>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>{`${t.name || t.type || 'object'} #${t.id}`}</option>
          ))}
          {typeof value === 'number' && value > 0 && !targets.some((t) => t.id === value) ? <option value={value}>{`missing #${value}`}</option> : null}
        </select>
      );
      break;
    }
    default:
      control = (
        <input aria-label={label} placeholder={mixed ? MIXED : (field.default ?? '')} defaultValue={typeof value === 'string' ? value : ''} disabled={readOnly} className={INPUT} onKeyDown={stop} onBlur={(e) => e.target.value !== (typeof value === 'string' ? value : '') && commit(e.target.value)} />
      );
  }
  return (
    <div key={key} className="flex flex-col gap-0.5">
      <label className="flex items-center gap-1.5">
        <span className="w-14 shrink-0 truncate text-muted-foreground" title={field.name}>{label}</span>
        {control}
      </label>
      {issue ? (
        <p role="alert" data-testid="field-issue" className="pl-[3.875rem] text-[11px] text-destructive">{issue}</p>
      ) : null}
    </div>
  );
}
