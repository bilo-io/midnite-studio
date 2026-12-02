import { renderPromptTemplate, type PromptTemplate, type PromptVariable } from '@midnite/studio-shared';

import { resolveContextTokens, type ContextOptions, type ContextPorts, type ResolvedToken } from './context-collector';
import { escapeContextTokens, findContextTokens } from './context-tokens';

/**
 * The assembly pipeline (Phase 110 Theme B): a template plus the values a person gave it becomes the
 * final system and user text.
 *
 *   1. a declared `file`, `git-diff` or `graph-query` variable with no value is bound to its dynamic token;
 *   2. Theme A's `renderPromptTemplate` substitutes `{{name}}` placeholders;
 *   3. the collector resolves every dynamic token (`{{repo.tree}}`, `{{file:…}}`, the ones step 1 bound) and
 *      fits them to one token budget shared by the system and user text.
 *
 * Only the template's own tokens resolve. A value a person typed or pasted is escaped first
 * (`escapeContextTokens`), so `{{file:.env}}` inside a value stays literal text and never reads a file; resolved
 * text, such as a fetched file's content, is not scanned again either.
 */

export type AssembleTemplate = Pick<PromptTemplate, 'systemPrompt' | 'userTemplate' | 'variables'>;

export interface AssembledPrompt {
  system: string;
  user: string;
  /** Required variables, or undeclared placeholders, still without a value. */
  missing: string[];
  resolved: ResolvedToken[];
  problems: string[];
  injectedTokens: number;
}

/** What a context variable stands for, as a dynamic token; `undefined` for a literal or one with no source. */
export function variableToken(variable: PromptVariable): string | undefined {
  const token = rawVariableToken(variable);
  if (token === undefined) return undefined;
  // A path or query that would end the token early, or span lines, does not read back as the same token: unbound, so it reports as missing.
  const [read] = findContextTokens(token);
  const arg = variable.kind === 'file' ? variable.path : variable.kind === 'graph-query' ? variable.query.trim() : undefined;
  return read && read.raw === token && (arg === undefined || read.arg === arg) ? token : undefined;
}

function rawVariableToken(variable: PromptVariable): string | undefined {
  switch (variable.kind) {
    case 'file':
      return variable.path ? `{{file:${variable.path}}}` : undefined;
    case 'git-diff':
      // `branch` needs a diff against a base ref, which no existing channel serves yet: left unbound, so the
      // variable reads as missing rather than silently injecting the wrong diff.
      return variable.scope === 'staged' ? '{{repo.diff:staged}}' : variable.scope === 'unstaged' ? '{{repo.diff:unstaged}}' : variable.scope === 'head' ? '{{repo.diff}}' : undefined;
    case 'graph-query':
      return variable.query.trim() === '' ? undefined : `{{graph:${variable.query.trim()}}}`;
    case 'literal':
      return undefined;
  }
}

const SPLIT = '\n\u0001prompt-lab-split\u0001\n';

export async function assemblePrompt(
  template: AssembleTemplate,
  values: Readonly<Record<string, string | undefined>>,
  ports: ContextPorts,
  options: ContextOptions = {},
): Promise<AssembledPrompt> {
  const bound: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(values)) bound[name] = value === undefined ? undefined : escapeContextTokens(value);
  for (const variable of template.variables) {
    if (bound[variable.name] !== undefined) continue;
    const token = variableToken(variable);
    if (token) bound[variable.name] = token;
  }
  const rendered = renderPromptTemplate(template, bound);
  const resolution = await resolveContextTokens(`${rendered.system}${SPLIT}${rendered.user}`, ports, options);
  const at = resolution.text.indexOf(SPLIT);
  const system = at === -1 ? resolution.text : resolution.text.slice(0, at);
  const user = at === -1 ? '' : resolution.text.slice(at + SPLIT.length);
  return { system, user, missing: rendered.missing, resolved: resolution.resolved, problems: resolution.problems, injectedTokens: resolution.injectedTokens };
}
