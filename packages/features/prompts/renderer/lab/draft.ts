import {
  checkPromptTemplateVariables,
  parsePromptTemplate,
  PROMPT_LIMITS,
  type PromptRunBookmark,
  type PromptTemplate,
  type PromptTemplateEntry,
  type PromptTemplateScope,
  type PromptVariable,
} from '@midnite/studio-shared';

/**
 * The Prompt Lab's draft model (Phase 110 Theme D). A draft is a template being edited plus where it will be
 * saved; it stays a plain object until Save, when the shared schema validates it. Pure: no React, no DOM.
 */

export interface PromptDraft {
  scope: PromptTemplateScope;
  /** The id it was loaded under; `null` for a template never saved. A changed `template.id` is a rename. */
  savedId: string | null;
  /** Stable for the draft's life, so values typed before its first save stay attached while its id is edited. */
  localId: string;
  template: PromptTemplate;
}

/** The key a template is known by in the explorer and the variable-set store: scope, repo and id. */
export function draftKey(scope: PromptTemplateScope, repoId: string | null, id: string): string {
  return scope === 'repo' ? `repo:${repoId ?? ''}:${id}` : `user:${id}`;
}

/** A title as a template id: lowercase, dashes, within the id cap. Empty when nothing usable is left. */
export function slugify(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, PROMPT_LIMITS.idLength)
    .replace(/-+$/, '');
}

/** An id not already in `taken`, from `base` (`review`, `review-2`, …). */
export function uniqueId(base: string, taken: ReadonlySet<string>): string {
  const root = base || 'prompt';
  if (!taken.has(root)) return root;
  for (let n = 2; ; n += 1) {
    const suffix = `-${n}`;
    const id = `${root.slice(0, PROMPT_LIMITS.idLength - suffix.length)}${suffix}`;
    if (!taken.has(id)) return id;
  }
}

export function blankTemplate(id: string, title = 'Untitled prompt'): PromptTemplate {
  return {
    version: 1,
    id,
    title,
    description: '',
    tags: [],
    targetModels: [],
    systemPrompt: '',
    userTemplate: '',
    variables: [],
  };
}

export function draftFromEntry(entry: PromptTemplateEntry): PromptDraft {
  return { scope: entry.scope, savedId: entry.template.id, localId: `${entry.scope}:${entry.template.id}`, template: entry.template };
}

/** A copy of a template under a new id and title, never carrying the original's timestamps. */
export function duplicateTemplate(template: PromptTemplate, id: string): PromptTemplate {
  // A copy starts its own history: the bookmarks were evaluations of the original.
  const { createdAt: _c, updatedAt: _u, history: _h, ...rest } = template;
  return { ...rest, id, title: `${template.title} (copy)`.slice(0, PROMPT_LIMITS.titleLength) };
}

/**
 * The template with `bookmark` appended to its history (Theme F): newest last, the oldest dropped past the
 * count cap or while the saved file would pass the store's size cap (with headroom for the store's stamps).
 */
export function withBookmark(template: PromptTemplate, bookmark: PromptRunBookmark): PromptTemplate {
  const budget = PROMPT_LIMITS.fileBytes - 4_096;
  let history = [...(template.history ?? []), bookmark].slice(-PROMPT_LIMITS.history);
  const size = (h: PromptRunBookmark[]): number => new TextEncoder().encode(JSON.stringify({ ...template, history: h }, null, 2)).length;
  while (history.length > 0 && size(history) > budget) history = history.slice(1);
  return history.length > 0 ? { ...template, history } : template;
}

/** Validate a draft against the wire schema. The message names the first field that fails. */
export function validateDraft(template: PromptTemplate): { ok: true; template: PromptTemplate } | { ok: false; message: string } {
  return parsePromptTemplate(template);
}

/** A literal variable for a placeholder the template uses but does not declare. */
export function declareLiteral(name: string): PromptVariable {
  return { name, kind: 'literal', required: true };
}

/** Declare every placeholder the template uses that has no variable yet, as a literal, in first-seen order. */
export function declareMissing(template: PromptTemplate): PromptTemplate {
  const { undeclared } = checkPromptTemplateVariables(template);
  if (undeclared.length === 0) return template;
  return { ...template, variables: [...template.variables, ...undeclared.map(declareLiteral)] };
}

/** Default for a variable when its kind changes: keeps the name, label, description and required flag. */
export function changeVariableKind(variable: PromptVariable, kind: PromptVariable['kind']): PromptVariable {
  const base = {
    name: variable.name,
    required: variable.required,
    ...(variable.label !== undefined ? { label: variable.label } : {}),
    ...(variable.description !== undefined ? { description: variable.description } : {}),
  };
  switch (kind) {
    case 'literal':
      return { ...base, kind };
    case 'file':
      return { ...base, kind };
    case 'git-diff':
      return { ...base, kind, scope: 'staged' };
    case 'graph-query':
      return { ...base, kind, query: '', limit: 20 };
  }
}

export interface AssembledText {
  system: string;
  user: string;
}

/** The assembled prompt as one text to copy or hand to an agent: the system part first, when there is one. */
export function combinedPrompt({ system, user }: AssembledText): string {
  const s = system.trim();
  return s === '' ? user : `${s}\n\n${user}`;
}

/** The longest run of backticks in `text`, so a fence around it can be one longer. */
function fenceFor(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  return '`'.repeat(longest + 1);
}

function fenced(text: string): string {
  const fence = fenceFor(text);
  return `${fence}text\n${text}\n${fence}`;
}

/**
 * The template and its assembled preview as one Markdown document: title, description, metadata, the variables
 * table, the raw template and (when given) the assembled prompt. Text bodies are fenced, with a fence longer than
 * any backtick run inside them, so nothing a template holds can break out of its block.
 */
export function toMarkdown(template: PromptTemplate, assembled?: AssembledText): string {
  const lines: string[] = [`# ${template.title}`, ''];
  if (template.description.trim()) lines.push(template.description.trim(), '');
  const meta: string[] = [`- **Id:** \`${template.id}\``];
  if (template.tags.length > 0) meta.push(`- **Tags:** ${template.tags.join(', ')}`);
  if (template.targetModels.length > 0) meta.push(`- **Models:** ${template.targetModels.join(', ')}`);
  lines.push(...meta, '');
  if (template.variables.length > 0) {
    lines.push('## Variables', '', '| Name | Kind | Required | Source |', '|---|---|---|---|');
    for (const v of template.variables) lines.push(`| \`${v.name}\` | ${v.kind} | ${v.required ? 'yes' : 'no'} | ${variableSource(v).replace(/\|/g, '\\|')} |`);
    lines.push('');
  }
  if (template.systemPrompt.trim()) lines.push('## System prompt', '', fenced(template.systemPrompt), '');
  lines.push('## User template', '', fenced(template.userTemplate), '');
  if (assembled) {
    lines.push('## Assembled prompt', '');
    if (assembled.system.trim()) lines.push('### System', '', fenced(assembled.system), '', '### User', '');
    lines.push(fenced(assembled.user), '');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

/** One line on where a variable's value comes from, for the Markdown table and the variables panel. */
export function variableSource(variable: PromptVariable): string {
  switch (variable.kind) {
    case 'literal':
      return variable.default !== undefined && variable.default !== '' ? `default: ${truncate(variable.default, 40)}` : 'typed value';
    case 'file':
      return variable.path ? `file ${variable.path}` : 'a file (choose one)';
    case 'git-diff':
      return `${variable.scope} diff`;
    case 'graph-query':
      return variable.query.trim() ? `graph: ${variable.query.trim()}` : 'a graph query (type one)';
  }
}

function truncate(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ');
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** A file name for the Markdown export: the template id, never a path. */
export function markdownFileName(template: Pick<PromptTemplate, 'id'>): string {
  return `${template.id || 'prompt'}.md`;
}
