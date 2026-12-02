import { z } from 'zod';

/**
 * Prompt templates (Phase 110 Theme A) — the wire contract for the Prompt & Context Lab.
 *
 * A template is a system prompt plus a user template with `{{name}}` placeholders, and a list of
 * declared variables. Each variable names where its value comes from: a literal the author types, a
 * repository file, a git diff, or a knowledge-graph query. Resolving the last three is Theme B's
 * assembly pipeline; this file only describes them and substitutes values once they are known.
 *
 * Templates live in two places, told apart by {@link PromptTemplateScope}: a repository's
 * `.midnite/prompts/<id>.json` (shared through the repo) and the app-wide user library. The store
 * stamps `createdAt` once and `updatedAt` on every save, so a template carries both when it was
 * first written and when it last changed.
 *
 * Pure: zod and nothing else, so main, the renderer and tests read the same rules.
 */

/** Hard caps, so a hand-edited or hostile file cannot balloon what the store reads. */
export const PROMPT_LIMITS = {
  idLength: 64,
  titleLength: 120,
  descriptionLength: 2_000,
  tags: 32,
  tagLength: 40,
  targetModels: 32,
  modelLength: 120,
  /** System prompt and user template, each. */
  bodyLength: 200_000,
  variables: 64,
  variableNameLength: 64,
  /** A literal variable's default value. */
  literalLength: 50_000,
  pathLength: 1_024,
  refLength: 255,
  queryLength: 2_000,
  /** A stored template file's size: the store refuses to write, and declines to read, anything larger. */
  fileBytes: 1024 * 1024,
  /** Bookmarked comparison outputs kept on one template (Theme F), newest last. */
  history: 20,
  /** One bookmarked output's text. */
  historyOutputLength: 8_000,
  /** One bookmark's evaluation note. */
  historyNoteLength: 2_000,
} as const;

/** The repo-relative directory a repository's templates live in. Created on the first save, never before. */
export const PROMPTS_REPO_DIR = '.midnite/prompts';

/** A template file's extension; the name before it is the template id. */
export const PROMPT_FILE_EXTENSION = '.json';

/** The on-disk shape this build writes. A file with a newer version is reported, not guessed at. */
export const PROMPT_TEMPLATE_VERSION = 1;

/**
 * A template id doubles as its file name, so it is a lowercase slug: no separators, no dots, nothing
 * that could climb out of the prompts directory.
 */
export const PromptTemplateIdSchema = z
  .string()
  .min(1)
  .max(PROMPT_LIMITS.idLength)
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'a template id is lowercase letters, digits and dashes');
export type PromptTemplateId = z.infer<typeof PromptTemplateIdSchema>;

/** A placeholder name: what `{{name}}` refers to. */
export const PromptVariableNameSchema = z
  .string()
  .min(1)
  .max(PROMPT_LIMITS.variableNameLength)
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'a variable name is a letter or underscore, then letters, digits or underscores');

export const PROMPT_VARIABLE_KINDS = ['literal', 'file', 'git-diff', 'graph-query'] as const;
export type PromptVariableKind = (typeof PROMPT_VARIABLE_KINDS)[number];

/** Which diff a `git-diff` variable injects. */
export const PROMPT_GIT_DIFF_SCOPES = ['staged', 'unstaged', 'head', 'branch'] as const;
export const PromptGitDiffScopeSchema = z.enum(PROMPT_GIT_DIFF_SCOPES);
export type PromptGitDiffScope = z.infer<typeof PromptGitDiffScopeSchema>;

/** A repo-relative path: no NUL, not absolute, never climbing out with `..`. */
const RepoRelativePathSchema = z
  .string()
  .min(1)
  .max(PROMPT_LIMITS.pathLength)
  .refine((p) => !p.includes('\0'), 'a path may not contain a NUL byte')
  .refine((p) => !p.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(p), 'a path is relative to the repository')
  .refine((p) => !p.split(/[\\/]/).includes('..'), 'a path may not climb out of the repository');

const VariableBase = {
  name: PromptVariableNameSchema,
  label: z.string().max(PROMPT_LIMITS.titleLength).optional(),
  description: z.string().max(PROMPT_LIMITS.descriptionLength).optional(),
  /** A required variable with no value is reported as missing when the template renders. */
  required: z.boolean().default(true),
};

/** A value the author types. */
export const PromptLiteralVariableSchema = z.object({
  ...VariableBase,
  kind: z.literal('literal'),
  default: z.string().max(PROMPT_LIMITS.literalLength).optional(),
});

/** A repository file's contents. */
export const PromptFileVariableSchema = z.object({
  ...VariableBase,
  kind: z.literal('file'),
  /** The file to read when the template runs without one chosen. */
  path: RepoRelativePathSchema.optional(),
});

/** A git diff of the active repository. */
export const PromptGitDiffVariableSchema = z.object({
  ...VariableBase,
  kind: z.literal('git-diff'),
  scope: PromptGitDiffScopeSchema.default('staged'),
  /** The base ref for `scope: 'branch'` (defaults to the repository's default branch when absent). */
  base: z.string().min(1).max(PROMPT_LIMITS.refLength).optional(),
});

/** Nodes from the repository's knowledge graph. */
export const PromptGraphQueryVariableSchema = z.object({
  ...VariableBase,
  kind: z.literal('graph-query'),
  query: z.string().max(PROMPT_LIMITS.queryLength).default(''),
  limit: z.number().int().min(1).max(200).default(20),
});

export const PromptVariableSchema = z.discriminatedUnion('kind', [
  PromptLiteralVariableSchema,
  PromptFileVariableSchema,
  PromptGitDiffVariableSchema,
  PromptGraphQueryVariableSchema,
]);
export type PromptVariable = z.infer<typeof PromptVariableSchema>;
export type PromptVariableInput = z.input<typeof PromptVariableSchema>;

/**
 * One output bookmarked from a multi-model comparison run (Phase 110 Theme F): which model wrote it, how fast,
 * how long, and the person's evaluation note. Kept on the template so a repo template's history travels with it.
 */
export const PromptRunBookmarkSchema = z.object({
  id: z.string().min(1).max(80),
  at: z.iso.datetime(),
  /** The engine id the run used (a roster agent, a custom agent's base CLI, or `ollama`). */
  engine: z.string().min(1).max(80),
  model: z.string().min(1).max(PROMPT_LIMITS.modelLength).nullable(),
  /** What the comparison matrix called the model. */
  label: z.string().min(1).max(PROMPT_LIMITS.titleLength),
  output: z.string().max(PROMPT_LIMITS.historyOutputLength),
  note: z.string().max(PROMPT_LIMITS.historyNoteLength).default(''),
  /** Milliseconds to the first streamed text, when any arrived. */
  ttftMs: z.number().int().nonnegative().nullable().default(null),
  totalMs: z.number().int().nonnegative(),
  /** Estimated completion tokens (the offline tokenizer), and the engine's own count when it reported one. */
  estimatedTokens: z.number().int().nonnegative(),
  reportedTokens: z.number().int().nonnegative().nullable().default(null),
});
export type PromptRunBookmark = z.infer<typeof PromptRunBookmarkSchema>;

export const PromptTemplateSchema = z
  .object({
    version: z.literal(PROMPT_TEMPLATE_VERSION).default(PROMPT_TEMPLATE_VERSION),
    id: PromptTemplateIdSchema,
    title: z.string().trim().min(1).max(PROMPT_LIMITS.titleLength),
    description: z.string().max(PROMPT_LIMITS.descriptionLength).default(''),
    tags: z.array(z.string().trim().min(1).max(PROMPT_LIMITS.tagLength)).max(PROMPT_LIMITS.tags).default([]),
    /** Model ids the template was written for (e.g. `claude-sonnet-4`, `llama3.1:8b`); empty means any. */
    targetModels: z.array(z.string().trim().min(1).max(PROMPT_LIMITS.modelLength)).max(PROMPT_LIMITS.targetModels).default([]),
    systemPrompt: z.string().max(PROMPT_LIMITS.bodyLength).default(''),
    userTemplate: z.string().max(PROMPT_LIMITS.bodyLength),
    variables: z.array(PromptVariableSchema).max(PROMPT_LIMITS.variables).default([]),
    /** When the template was first saved. Stamped by the store; a caller's value is kept only on the first save. */
    createdAt: z.iso.datetime().optional(),
    /** When the template was last saved. Stamped by the store on every save. */
    updatedAt: z.iso.datetime().optional(),
    /** Outputs bookmarked from comparison runs (Theme F). Optional, so a template that never ran writes none. */
    history: z.array(PromptRunBookmarkSchema).max(PROMPT_LIMITS.history).optional(),
  })
  .superRefine((template, ctx) => {
    const seen = new Set<string>();
    template.variables.forEach((variable, index) => {
      if (seen.has(variable.name)) {
        ctx.addIssue({ code: 'custom', path: ['variables', index, 'name'], message: `variable "${variable.name}" is declared twice` });
      }
      seen.add(variable.name);
    });
  });
export type PromptTemplate = z.infer<typeof PromptTemplateSchema>;
export type PromptTemplateInput = z.input<typeof PromptTemplateSchema>;

/** Where a template lives: the active repository's `.midnite/prompts/`, or the app-wide user library. */
export const PROMPT_TEMPLATE_SCOPES = ['repo', 'user'] as const;
export const PromptTemplateScopeSchema = z.enum(PROMPT_TEMPLATE_SCOPES);
export type PromptTemplateScope = z.infer<typeof PromptTemplateScopeSchema>;

/** One stored template and where it came from. `file` is the bare file name, never a path. */
export const PromptTemplateEntrySchema = z.object({
  scope: PromptTemplateScopeSchema,
  file: z.string().min(1),
  template: PromptTemplateSchema,
});
export type PromptTemplateEntry = z.infer<typeof PromptTemplateEntrySchema>;

/** A template file the store could not read, reported beside the ones it could. */
export const PromptTemplateProblemSchema = z.object({
  scope: PromptTemplateScopeSchema,
  file: z.string().min(1),
  message: z.string(),
});
export type PromptTemplateProblem = z.infer<typeof PromptTemplateProblemSchema>;

/** The file name a template is stored under. */
export function promptTemplateFileName(id: PromptTemplateId): string {
  return `${id}${PROMPT_FILE_EXTENSION}`;
}

/** Parse an unknown value (a file's JSON) into a template, never throwing. */
export function parsePromptTemplate(raw: unknown): { ok: true; template: PromptTemplate } | { ok: false; message: string } {
  const parsed = PromptTemplateSchema.safeParse(raw);
  if (parsed.success) return { ok: true, template: parsed.data };
  const issue = parsed.error.issues[0];
  const where = issue && issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
  return { ok: false, message: `${where}${issue?.message ?? 'invalid template'}` };
}

// ── placeholders ────────────────────────────────────────────────────────────────

/**
 * `{{name}}`, with optional inner whitespace. A backslash before the braces (`\{{name}}`) escapes
 * them: the placeholder is left as literal `{{name}}` text and never substituted.
 */
const PLACEHOLDER = /(\\?)\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

/** The distinct placeholder names a text refers to, in first-seen order. Escaped ones are not references. */
export function promptPlaceholders(text: string): string[] {
  const names: string[] = [];
  for (const match of text.matchAll(PLACEHOLDER)) {
    const [, escape, name] = match;
    if (escape || !name || names.includes(name)) continue;
    names.push(name);
  }
  return names;
}

/**
 * Replace each `{{name}}` with `values[name]`. A name with no value is left in place and reported in
 * `missing` (once each, first-seen order), so a half-filled preview still reads. Values are inserted
 * verbatim — a value that itself contains `{{x}}` is not substituted again.
 */
export function substitutePromptVariables(
  text: string,
  values: Readonly<Record<string, string | undefined>>,
): { text: string; missing: string[] } {
  const missing: string[] = [];
  const out = text.replace(PLACEHOLDER, (whole: string, escape: string, name: string) => {
    if (escape) return whole.slice(1);
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    if (value === undefined) {
      if (!missing.includes(name)) missing.push(name);
      return whole;
    }
    return value;
  });
  return { text: out, missing };
}

/** How a template's placeholders and declared variables disagree. Both empty means they match. */
export function checkPromptTemplateVariables(template: Pick<PromptTemplate, 'systemPrompt' | 'userTemplate' | 'variables'>): {
  /** Placeholders with no declared variable. */
  undeclared: string[];
  /** Declared variables no placeholder uses. */
  unused: string[];
} {
  const used = promptPlaceholders(`${template.systemPrompt}\n${template.userTemplate}`);
  const declared = template.variables.map((v) => v.name);
  return {
    undeclared: used.filter((name) => !declared.includes(name)),
    unused: declared.filter((name) => !used.includes(name)),
  };
}

/**
 * Render a template with the values gathered for it. A literal variable with no value falls back to
 * its `default`. `missing` lists the required variables still without a value, plus any undeclared
 * placeholder left unfilled; optional variables with no value render as empty text.
 */
export function renderPromptTemplate(
  template: Pick<PromptTemplate, 'systemPrompt' | 'userTemplate' | 'variables'>,
  values: Readonly<Record<string, string | undefined>>,
): { system: string; user: string; missing: string[] } {
  // Null-prototype, so a value keyed `__proto__` is just a value.
  const resolved: Record<string, string | undefined> = Object.create(null) as Record<string, string | undefined>;
  for (const [name, value] of Object.entries(values)) resolved[name] = value;
  for (const variable of template.variables) {
    if (resolved[variable.name] !== undefined) continue;
    if (variable.kind === 'literal' && variable.default !== undefined) resolved[variable.name] = variable.default;
    else if (!variable.required) resolved[variable.name] = '';
  }
  const system = substitutePromptVariables(template.systemPrompt, resolved);
  const user = substitutePromptVariables(template.userTemplate, resolved);
  const missing = [...system.missing];
  for (const name of user.missing) if (!missing.includes(name)) missing.push(name);
  return { system: system.text, user: user.text, missing };
}
