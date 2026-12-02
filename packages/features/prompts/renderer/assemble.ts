import { renderPromptTemplate, type PromptTemplate, type PromptVariable } from '@midnite/studio-shared';

import { resolveContextTokens, type ContextOptions, type ContextPorts, type ResolvedToken } from './context-collector';

/**
 * The assembly pipeline (Phase 110 Theme B): a template plus the values a person gave it becomes the
 * final system and user text.
 *
 *   1. a declared `file`, `git-diff` or `graph-query` variable with no value is bound to its dynamic token;
 *   2. Theme A's `renderPromptTemplate` substitutes `{{name}}` placeholders;
 *   3. the collector resolves every dynamic token (`{{repo.tree}}`, `{{file:…}}`, the ones step 1 bound) and
 *      fits them to one token budget shared by the system and user text.
 *
 * A value a person typed is inserted verbatim by step 2, but step 3 reads the whole text, so a token typed
 * into a value resolves too. That is by design (it is their repository and their prompt), and a token inside
 * a fetched file is never re-read: resolved text is not scanned again.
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
  const bound: Record<string, string | undefined> = { ...values };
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
