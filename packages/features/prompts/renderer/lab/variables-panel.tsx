import { useState } from 'react';
import { LuPlus, LuSave, LuTrash2, LuX } from 'react-icons/lu';

import {
  PROMPT_GIT_DIFF_SCOPES,
  PROMPT_VARIABLE_KINDS,
  PromptVariableNameSchema,
  type PromptGitDiffScope,
  type PromptVariable,
} from '@midnite/studio-shared';

import { changeVariableKind, variableSource } from './draft';
import type { VariableSet } from './lab-store';

/**
 * The variables panel (Phase 110 Theme D): each declared variable's definition (kind and source) and its live
 * test value, the placeholders still undeclared, and the saved variable sets to switch between.
 *
 * A test value always wins. Left empty, a literal falls back to its default and a context variable to its
 * source (`file`, `git-diff`, `graph-query`), which the preview resolves from the repository.
 */

const KIND_LABEL: Record<PromptVariable['kind'], string> = {
  literal: 'Text',
  file: 'File',
  'git-diff': 'Git diff',
  'graph-query': 'Graph',
};

const FIELD = 'rounded-md border border-border bg-background px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-ring';
const SMALL_BUTTON = 'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border px-2 py-1 text-[11px] hover:bg-accent disabled:opacity-50';

export function VariablesPanel({
  variables,
  undeclared,
  values,
  onVariablesChange,
  onValueChange,
  onValueClear,
  onDeclareMissing,
  sets,
  onApplySet,
  onSaveSet,
  onDeleteSet,
}: {
  variables: readonly PromptVariable[];
  undeclared: readonly string[];
  values: Readonly<Record<string, string>>;
  onVariablesChange: (next: PromptVariable[]) => void;
  onValueChange: (name: string, value: string) => void;
  onValueClear: (name: string) => void;
  onDeclareMissing: () => void;
  sets: readonly VariableSet[];
  onApplySet: (set: VariableSet) => void;
  onSaveSet: (name: string) => void;
  onDeleteSet: (name: string) => void;
}) {
  const [newName, setNewName] = useState('');
  const [setName, setSetName] = useState('');
  const [selectedSet, setSelectedSet] = useState('');

  const nameError = newName === '' ? null : !PromptVariableNameSchema.safeParse(newName).success ? 'letters, digits and _' : variables.some((v) => v.name === newName) ? 'already declared' : null;

  const update = (index: number, next: PromptVariable): void => onVariablesChange(variables.map((v, i) => (i === index ? next : v)));
  const remove = (index: number): void => onVariablesChange(variables.filter((_, i) => i !== index));
  const add = (): void => {
    if (!newName || nameError) return;
    onVariablesChange([...variables, { name: newName, kind: 'literal', required: true }]);
    setNewName('');
  };

  return (
    <section aria-label="Variables" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-w-0 flex-1 items-center gap-2 text-[11px] text-muted-foreground">
          <span className="shrink-0">Variable set</span>
          <select
            aria-label="Variable set"
            className={`${FIELD} min-w-0 flex-1`}
            value={selectedSet}
            onChange={(event) => {
              setSelectedSet(event.target.value);
              const found = sets.find((s) => s.name === event.target.value);
              if (found) onApplySet(found);
            }}
          >
            <option value="">{sets.length === 0 ? 'No saved sets' : 'Choose a set…'}</option>
            {sets.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        {selectedSet ? (
          <button
            type="button"
            className={SMALL_BUTTON}
            aria-label={`Delete set ${selectedSet}`}
            onClick={() => {
              onDeleteSet(selectedSet);
              setSelectedSet('');
            }}
          >
            <LuTrash2 aria-hidden /> Delete set
          </button>
        ) : null}
        <form
          className="flex items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            if (!setName.trim()) return;
            onSaveSet(setName);
            setSelectedSet(setName.trim());
            setSetName('');
          }}
        >
          <input aria-label="New set name" className={`${FIELD} w-28`} placeholder="Set name" value={setName} onChange={(e) => setSetName(e.target.value)} />
          <button type="submit" className={SMALL_BUTTON} disabled={!setName.trim()}>
            <LuSave aria-hidden /> Save set
          </button>
        </form>
      </div>

      {undeclared.length > 0 ? (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[11px]">
          <span>
            Used but not declared: {undeclared.map((n) => <code key={n} className="mx-0.5 font-mono">{`{{${n}}}`}</code>)}
          </span>
          <button type="button" className={SMALL_BUTTON} onClick={onDeclareMissing}>
            Declare {undeclared.length === 1 ? 'it' : 'all'}
          </button>
        </div>
      ) : null}

      {variables.length === 0 ? (
        <p className="text-xs text-muted-foreground">No variables yet. Type <code className="font-mono">{'{{name}}'}</code> in the template, or add one below.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {variables.map((variable, index) => (
            <VariableRow
              key={variable.name}
              variable={variable}
              value={values[variable.name]}
              onChange={(next) => update(index, next)}
              onRemove={() => remove(index)}
              onValueChange={(value) => onValueChange(variable.name, value)}
              onValueClear={() => onValueClear(variable.name)}
            />
          ))}
        </ul>
      )}

      <form
        className="flex items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <input aria-label="New variable name" className={`${FIELD} w-40 font-mono`} placeholder="new_variable" value={newName} onChange={(e) => setNewName(e.target.value)} />
        <button type="submit" className={SMALL_BUTTON} disabled={!newName || nameError !== null}>
          <LuPlus aria-hidden /> Add variable
        </button>
        {nameError ? <span className="text-[11px] text-destructive">{nameError}</span> : null}
      </form>
    </section>
  );
}

function VariableRow({
  variable,
  value,
  onChange,
  onRemove,
  onValueChange,
  onValueClear,
}: {
  variable: PromptVariable;
  value: string | undefined;
  onChange: (next: PromptVariable) => void;
  onRemove: () => void;
  onValueChange: (value: string) => void;
  onValueClear: () => void;
}) {
  return (
    <li className="rounded-md border border-border bg-card/40 p-2" data-variable={variable.name}>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate font-mono text-xs text-sky-600 dark:text-sky-300">{`{{${variable.name}}}`}</code>
        <select
          aria-label={`Kind of ${variable.name}`}
          className={`${FIELD} w-24`}
          value={variable.kind}
          onChange={(event) => onChange(changeVariableKind(variable, event.target.value as PromptVariable['kind']))}
        >
          {PROMPT_VARIABLE_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {KIND_LABEL[kind]}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <input type="checkbox" checked={variable.required} onChange={(e) => onChange({ ...variable, required: e.target.checked })} />
          Required
        </label>
        <button type="button" aria-label={`Remove ${variable.name}`} className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground" onClick={onRemove}>
          <LuX aria-hidden />
        </button>
      </div>
      <div className="mt-1.5 grid gap-1.5">
        <SourceField variable={variable} onChange={onChange} />
        <div className="flex items-start gap-1">
          <textarea
            aria-label={`Value of ${variable.name}`}
            className={`${FIELD} min-h-[2rem] w-full resize-y font-mono`}
            rows={variable.kind === 'literal' ? 2 : 1}
            placeholder={variable.kind === 'literal' ? (variable.default ? `Default: ${variable.default}` : 'Test value') : `Override — empty uses ${variableSource(variable)}`}
            value={value ?? ''}
            onChange={(event) => onValueChange(event.target.value)}
          />
          {value !== undefined ? (
            <button type="button" aria-label={`Clear value of ${variable.name}`} className="rounded p-1 text-muted-foreground hover:bg-accent" onClick={onValueClear}>
              <LuX aria-hidden />
            </button>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function SourceField({ variable, onChange }: { variable: PromptVariable; onChange: (next: PromptVariable) => void }) {
  switch (variable.kind) {
    case 'literal':
      return (
        <input
          aria-label={`Default of ${variable.name}`}
          className={`${FIELD} w-full`}
          placeholder="Default value (optional)"
          value={variable.default ?? ''}
          onChange={(e) => {
            const { default: _d, ...rest } = variable;
            onChange(e.target.value === '' ? rest : { ...rest, default: e.target.value });
          }}
        />
      );
    case 'file':
      return (
        <input
          aria-label={`Path of ${variable.name}`}
          className={`${FIELD} w-full font-mono`}
          placeholder="src/path/to/file.ts"
          value={variable.path ?? ''}
          onChange={(e) => {
            const { path: _p, ...rest } = variable;
            onChange(e.target.value === '' ? rest : { ...rest, path: e.target.value });
          }}
        />
      );
    case 'git-diff':
      return (
        <select
          aria-label={`Diff scope of ${variable.name}`}
          className={`${FIELD} w-full`}
          value={variable.scope}
          onChange={(e) => onChange({ ...variable, scope: e.target.value as PromptGitDiffScope })}
        >
          {PROMPT_GIT_DIFF_SCOPES.map((scope) => (
            <option key={scope} value={scope}>
              {scope === 'head' ? 'All uncommitted (head)' : scope === 'branch' ? 'Against a base branch (not resolved yet)' : scope}
            </option>
          ))}
        </select>
      );
    case 'graph-query':
      return (
        <input
          aria-label={`Graph query of ${variable.name}`}
          className={`${FIELD} w-full`}
          placeholder="A node name, e.g. Router"
          value={variable.query}
          onChange={(e) => onChange({ ...variable, query: e.target.value })}
        />
      );
  }
}
