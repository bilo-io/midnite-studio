import { LuCopyPlus, LuSave, LuTrash2 } from 'react-icons/lu';

import type { PromptTemplate, PromptTemplateScope } from '@midnite/studio-shared';

/**
 * The metadata header (Phase 110 Theme D): title, id, where it lives, description, tags and target models, and
 * the template's own Save / Duplicate / Delete.
 */

const FIELD = 'rounded-md border border-border bg-background px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-ring';
const BUTTON = 'inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-accent disabled:opacity-50';

const splitList = (text: string): string[] =>
  text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function TemplateHeader({
  resetKey,
  template,
  scope,
  saved,
  dirty,
  saving,
  canSaveToRepo,
  onChange,
  onScopeChange,
  onSave,
  onDuplicate,
  onDelete,
  error,
}: {
  /** Changes when another draft opens, so the comma-list fields (edited on blur) reload instead of keeping stale text. */
  resetKey: string;
  template: PromptTemplate;
  scope: PromptTemplateScope;
  /** True once the template exists on disk: its scope is then fixed. */
  saved: boolean;
  dirty: boolean;
  saving: boolean;
  canSaveToRepo: boolean;
  onChange: (next: PromptTemplate) => void;
  onScopeChange: (scope: PromptTemplateScope) => void;
  onSave: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  error: string | null;
}) {
  return (
    <header className="flex flex-col gap-2 border-b border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label="Title"
          className={`${FIELD} min-w-0 flex-1 text-sm font-medium`}
          value={template.title}
          onChange={(e) => onChange({ ...template, title: e.target.value })}
        />
        <input
          aria-label="Template id"
          title="The file name: lowercase letters, digits and dashes"
          className={`${FIELD} w-40 font-mono`}
          value={template.id}
          onChange={(e) => onChange({ ...template, id: e.target.value.toLowerCase() })}
        />
        <select
          aria-label="Saved in"
          className={FIELD}
          value={scope}
          disabled={saved}
          title={saved ? 'Duplicate the template to keep a copy elsewhere' : undefined}
          onChange={(e) => onScopeChange(e.target.value as PromptTemplateScope)}
        >
          <option value="user">My library</option>
          <option value="repo" disabled={!canSaveToRepo}>
            Repository
          </option>
        </select>
        <button type="button" className={BUTTON} disabled={!dirty || saving} onClick={onSave}>
          <LuSave aria-hidden /> {saving ? 'Saving…' : dirty ? 'Save' : 'Saved'}
        </button>
        <button type="button" className={BUTTON} onClick={onDuplicate}>
          <LuCopyPlus aria-hidden /> Duplicate
        </button>
        {saved ? (
          <button type="button" className={`${BUTTON} text-destructive`} onClick={onDelete}>
            <LuTrash2 aria-hidden /> Delete
          </button>
        ) : null}
      </div>
      <input
        aria-label="Description"
        className={`${FIELD} w-full`}
        placeholder="What this prompt is for"
        value={template.description}
        onChange={(e) => onChange({ ...template, description: e.target.value })}
      />
      <div className="flex flex-wrap gap-2">
        <input
          aria-label="Tags"
          className={`${FIELD} min-w-0 flex-1`}
          placeholder="Tags, comma separated"
          defaultValue={template.tags.join(', ')}
          key={`tags:${resetKey}`}
          onBlur={(e) => onChange({ ...template, tags: splitList(e.target.value) })}
        />
        <input
          aria-label="Target models"
          className={`${FIELD} min-w-0 flex-1`}
          placeholder="Target models, comma separated (empty: any)"
          defaultValue={template.targetModels.join(', ')}
          key={`models:${resetKey}`}
          onBlur={(e) => onChange({ ...template, targetModels: splitList(e.target.value) })}
        />
      </div>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </header>
  );
}
