import { describe, expect, it } from 'vitest';

import { CHANNELS, schemas } from './ipc';

import {
  checkPromptTemplateVariables,
  parsePromptTemplate,
  PromptTemplateSchema,
  PromptVariableSchema,
  promptPlaceholders,
  promptTemplateFileName,
  renderPromptTemplate,
  substitutePromptVariables,
} from './prompts';

const minimal = { id: 'review-diff', title: 'Review a diff', userTemplate: 'Review:\n{{diff}}' };

describe('PromptTemplateSchema', () => {
  it('fills every optional field with its default', () => {
    const t = PromptTemplateSchema.parse(minimal);
    expect(t).toMatchObject({ version: 1, description: '', tags: [], targetModels: [], systemPrompt: '', variables: [] });
    expect(t.createdAt).toBeUndefined();
  });

  it('refuses an id that could leave the prompts directory', () => {
    for (const id of ['../evil', 'a/b', 'Upper', '.hidden', 'a.json', '', '-lead']) {
      expect(PromptTemplateSchema.safeParse({ ...minimal, id }).success, id).toBe(false);
    }
    expect(promptTemplateFileName('review-diff')).toBe('review-diff.json');
  });

  it('requires a non-blank title and a user template', () => {
    expect(PromptTemplateSchema.safeParse({ ...minimal, title: '   ' }).success).toBe(false);
    expect(PromptTemplateSchema.safeParse({ id: 'x', title: 'x' }).success).toBe(false);
  });

  it('refuses a variable declared twice', () => {
    const result = parsePromptTemplate({
      ...minimal,
      variables: [
        { kind: 'literal', name: 'diff' },
        { kind: 'git-diff', name: 'diff' },
      ],
    });
    expect(result).toEqual({ ok: false, message: expect.stringContaining('declared twice') });
  });

  it('refuses a newer on-disk version rather than guessing at it', () => {
    expect(parsePromptTemplate({ ...minimal, version: 2 }).ok).toBe(false);
  });

  it('accepts ISO timestamps and refuses anything else', () => {
    expect(PromptTemplateSchema.safeParse({ ...minimal, createdAt: '2026-12-02T10:00:00.000Z' }).success).toBe(true);
    expect(PromptTemplateSchema.safeParse({ ...minimal, updatedAt: 'yesterday' }).success).toBe(false);
  });

  it('never throws on garbage', () => {
    for (const raw of [null, 42, 'x', [], {}]) expect(parsePromptTemplate(raw).ok).toBe(false);
  });
});

describe('PromptVariableSchema', () => {
  it('parses every kind with its defaults', () => {
    expect(PromptVariableSchema.parse({ kind: 'literal', name: 'tone', default: 'terse' })).toMatchObject({ required: true });
    expect(PromptVariableSchema.parse({ kind: 'file', name: 'spec', path: 'docs/SPEC.md' })).toMatchObject({ path: 'docs/SPEC.md' });
    expect(PromptVariableSchema.parse({ kind: 'git-diff', name: 'diff' })).toMatchObject({ scope: 'staged' });
    expect(PromptVariableSchema.parse({ kind: 'graph-query', name: 'ctx' })).toMatchObject({ query: '', limit: 20 });
  });

  it('refuses an unknown kind and a name that is not an identifier', () => {
    expect(PromptVariableSchema.safeParse({ kind: 'shell', name: 'x' }).success).toBe(false);
    expect(PromptVariableSchema.safeParse({ kind: 'literal', name: '1st' }).success).toBe(false);
    expect(PromptVariableSchema.safeParse({ kind: 'literal', name: 'a-b' }).success).toBe(false);
  });

  it('keeps a file variable inside the repository', () => {
    for (const path of ['/etc/passwd', '../secrets', 'a/../../b', 'C:\\x', 'a\0b']) {
      expect(PromptVariableSchema.safeParse({ kind: 'file', name: 'f', path }).success, path).toBe(false);
    }
  });

  it('bounds a graph query limit', () => {
    expect(PromptVariableSchema.safeParse({ kind: 'graph-query', name: 'q', limit: 0 }).success).toBe(false);
    expect(PromptVariableSchema.safeParse({ kind: 'graph-query', name: 'q', limit: 201 }).success).toBe(false);
  });
});

describe('placeholders and substitution', () => {
  it('finds each placeholder once, in order, ignoring escaped ones', () => {
    expect(promptPlaceholders('{{a}} {{ b }} {{a}} \\{{c}} {{not-valid}}')).toEqual(['a', 'b']);
  });

  it('substitutes values and leaves the missing ones in place', () => {
    expect(substitutePromptVariables('Hi {{name}}, see {{ file }} and {{file}}.', { name: 'Ada' })).toEqual({
      text: 'Hi Ada, see {{ file }} and {{file}}.',
      missing: ['file'],
    });
  });

  it('inserts values verbatim, without substituting inside them', () => {
    expect(substitutePromptVariables('{{a}}', { a: '{{b}} $& $1' }).text).toBe('{{b}} $& $1');
  });

  it('unescapes an escaped placeholder', () => {
    expect(substitutePromptVariables('\\{{a}} {{a}}', { a: 'x' }).text).toBe('{{a}} x');
  });

  it('treats a __proto__ key as an ordinary value when rendering', () => {
    const t = PromptTemplateSchema.parse({ ...minimal, userTemplate: '{{__proto__}}' });
    expect(renderPromptTemplate(t, JSON.parse('{"__proto__":"x"}') as Record<string, string>).user).toBe('x');
  });

  it('does not read inherited properties as values', () => {
    expect(substitutePromptVariables('{{toString}}', {}).missing).toEqual(['toString']);
  });
});

describe('template-level checks', () => {
  const template = PromptTemplateSchema.parse({
    ...minimal,
    systemPrompt: 'You are {{persona}}.',
    userTemplate: 'Tone: {{tone}}\n{{diff}}\n{{extra}}\n{{stray}}',
    variables: [
      { kind: 'literal', name: 'persona' },
      { kind: 'literal', name: 'tone', default: 'terse' },
      { kind: 'git-diff', name: 'diff' },
      { kind: 'literal', name: 'extra', required: false },
      { kind: 'file', name: 'unusedFile' },
    ],
  });

  it('reports undeclared placeholders and unused variables', () => {
    expect(checkPromptTemplateVariables(template)).toEqual({ undeclared: ['stray'], unused: ['unusedFile'] });
  });

  it('renders with defaults, blanks optional variables and lists what is still missing', () => {
    expect(renderPromptTemplate(template, { diff: '+a' })).toEqual({
      system: 'You are {{persona}}.',
      user: 'Tone: terse\n+a\n\n{{stray}}',
      missing: ['persona', 'stray'],
    });
  });

  it('lets a given value override a literal default', () => {
    expect(renderPromptTemplate(template, { persona: 'a reviewer', tone: 'warm', diff: '', stray: '!' })).toEqual({
      system: 'You are a reviewer.',
      user: 'Tone: warm\n\n\n!',
      missing: [],
    });
  });
});

describe('prompts IPC contract', () => {
  it('namespaces the three channels under mstudio:prompts:', () => {
    expect([CHANNELS.promptsList, CHANNELS.promptsSave, CHANNELS.promptsDelete]).toEqual([
      'mstudio:prompts:list',
      'mstudio:prompts:save',
      'mstudio:prompts:delete',
    ]);
  });

  it('lists with no payload, or for one repository', () => {
    expect(schemas.PromptsListRequest.safeParse(undefined).success).toBe(true);
    expect(schemas.PromptsListRequest.safeParse({ repoId: 'r1' }).success).toBe(true);
    expect(schemas.PromptsListRequest.safeParse({ repoId: '' }).success).toBe(false);
  });

  it('needs a repoId for a repo-scoped save or delete, not a user-scoped one', () => {
    expect(schemas.PromptsSaveRequest.safeParse({ scope: 'repo', template: minimal }).success).toBe(false);
    expect(schemas.PromptsSaveRequest.safeParse({ scope: 'repo', repoId: 'r1', template: minimal }).success).toBe(true);
    expect(schemas.PromptsSaveRequest.safeParse({ scope: 'user', template: minimal }).success).toBe(true);
    expect(schemas.PromptsDeleteRequest.safeParse({ scope: 'repo', id: 'x' }).success).toBe(false);
    expect(schemas.PromptsDeleteRequest.safeParse({ scope: 'user', id: '../x' }).success).toBe(false);
    expect(schemas.PromptsDeleteRequest.safeParse({ scope: 'user', id: 'x' }).success).toBe(true);
  });

  it('answers a save with the GitOpResult envelope', () => {
    expect(schemas.PromptsSaveResponse.safeParse({ ok: false, kind: 'error', message: 'disk full' }).success).toBe(true);
    const entry = { scope: 'user', file: 'review-diff.json', template: minimal };
    expect(schemas.PromptsSaveResponse.safeParse({ ok: true, value: entry }).success).toBe(true);
  });
});
