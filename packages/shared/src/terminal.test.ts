import { describe, expect, it } from 'vitest';

import {
  AGENT_MODES,
  AgentDefinitionSchema,
  AgentModeSchema,
  AgentStatusSchema,
  BUILTIN_AGENTS,
  DEFAULT_AGENT_MODE,
  RegexSource,
  SessionActivitySchema,
  TerminalSessionSchema,
  TerminalSurfaceSchema,
  buildResumeCommand,
  formatShellResumeCommand,
  quotePosixArg,
  sessionAppId,
  type AgentDefinition,
} from './terminal';
import { AgentListResponse, TerminalSaveRequest } from './ipc/schemas';

/**
 * The roster is the contract every terminal surface reads off, and it grew
 * from one entry to four. Every guarantee below used to be true of a list with
 * a single element in it, where "true for all agents" and "true for Claude"
 * were the same sentence — so each is re-asserted as a table over the whole
 * roster, which is what stops a fifth entry being added half-wired.
 */
describe('BUILTIN_AGENTS', () => {
  it('ships the terminal agents the + menu offers', () => {
    expect(BUILTIN_AGENTS.map((a) => a.id)).toEqual([
      'claude',
      'cursor',
      'agy',
      'codex',
      'copilot',
      'openclaude',
      'opencode',
      'kilo',
      'aider',
      'cline',
      'grok',
      'goose',
    ]);
  });

  it.each(BUILTIN_AGENTS.map((agent) => [agent.id, agent] as const))(
    'validates %s against its own schema',
    (_id, agent) => {
      expect(AgentDefinitionSchema.safeParse(agent).success).toBe(true);
    },
  );

  /**
   * The install hint is what a disabled menu item says instead of nothing, so
   * an entry without one degrades to a greyed row with no explanation — the
   * single most frustrating thing a menu can show.
   */
  it.each(BUILTIN_AGENTS.map((agent) => [agent.id, agent] as const))(
    '%s carries an install hint',
    (_id, agent) => {
      expect(agent.install).toBeTruthy();
    },
  );

  it.each(BUILTIN_AGENTS.map((agent) => [agent.id, agent] as const))(
    '%s carries a valid signature matching its agentId',
    (id, agent) => {
      expect(agent.signatures).toBeDefined();
      expect(agent.signatures?.agentId).toBe(id);
      expect(Array.isArray(agent.signatures?.emails)).toBe(true);
      expect(Array.isArray(agent.signatures?.names)).toBe(true);
      expect(agent.signatures!.emails.length + agent.signatures!.names.length).toBeGreaterThan(0);
    },
  );

  it.each(BUILTIN_AGENTS.map((agent) => [agent.id, agent] as const))(
    '%s carries an update command',
    (_id, agent) => {
      expect(agent.update).toBeTruthy();
    },
  );

  it.each(BUILTIN_AGENTS.map((agent) => [agent.id, agent] as const))(
    '%s carries a documentation URL',
    (_id, agent) => {
      expect(agent.docsUrl).toMatch(/^https?:\/\//);
    },
  );

  it.each(BUILTIN_AGENTS.map((agent) => [agent.id, agent] as const))(
    '%s carries an API key environment variable name',
    (_id, agent) => {
      expect(agent.apiKeyEnvVar).toMatch(/^[A-Z0-9_]+$/);
    },
  );

  it.each(BUILTIN_AGENTS.map((agent) => [agent.id, agent] as const))(
    '%s carries an uninstall command',
    (_id, agent) => {
      expect(agent.uninstall).toBeDefined();
      expect(agent.uninstall).toMatch(/\S+/);
    },
  );

  it('defines valid agent modes and default mode', () => {
    expect(AGENT_MODES).toEqual(['cli', 'api', 'both', 'none']);
    expect(DEFAULT_AGENT_MODE).toBe('both');
    expect(AgentModeSchema.safeParse('cli').success).toBe(true);
    expect(AgentModeSchema.safeParse('api').success).toBe(true);
    expect(AgentModeSchema.safeParse('both').success).toBe(true);
    expect(AgentModeSchema.safeParse('none').success).toBe(true);
    expect(AgentModeSchema.safeParse('invalid').success).toBe(false);
  });

  it.each(BUILTIN_AGENTS.map((agent) => [agent.id, agent] as const))(
    '%s carries a brand accent',
    (_id, agent) => {
      expect(agent.accent).toMatch(/^#[0-9a-f]{6}$/i);
    },
  );

  it('gives every agent a distinct accent, so a row is identifiable by colour', () => {
    const accents = new Set(BUILTIN_AGENTS.map((a) => a.accent.toLowerCase()));
    expect(accents.size).toBe(BUILTIN_AGENTS.length);
  });

  /**
   * `icon` defaults to `id` in the registry, so an entry only names one when
   * the two differ — `agy` is the command, `antigravity` is what the mark is
   * called. Asserting the *resolved* key is unique keeps two agents from
   * quietly sharing a glyph.
   */
  it('resolves every agent to a distinct icon key', () => {
    const keys = BUILTIN_AGENTS.map((a) => a.icon ?? a.id);
    expect(new Set(keys).size).toBe(BUILTIN_AGENTS.length);
  });

  /**
   * `goose` is the one documented exception: bare `goose` prints its own
   * `--help` rather than starting a session (goose-docs.ai's own CLI
   * commands guide) — `goose session` does — so its `args` carries that
   * subcommand rather than being empty like every other row's.
   */
  it('starts each agent with a bare command and no args, except goose', () => {
    for (const agent of BUILTIN_AGENTS) {
      expect(agent.command).not.toMatch(/\s/);
      if (agent.id === 'goose') {
        expect(agent.args).toEqual(['session']);
      } else {
        expect(agent.args).toEqual([]);
      }
    }
  });
});

describe('AgentDefinitionSchema', () => {
  const minimal = { id: 'a', label: 'A', command: 'a', accent: '#ffffff' };

  it('leaves icon, install, and resume absent rather than inventing them', () => {
    const parsed = AgentDefinitionSchema.parse(minimal);
    expect(parsed.icon).toBeUndefined();
    expect(parsed.install).toBeUndefined();
    expect(parsed.resume).toBeUndefined();
  });

  it('parses resume as an array of strings', () => {
    const parsed = AgentDefinitionSchema.parse({ ...minimal, resume: ['--continue'] });
    expect(parsed.resume).toEqual(['--continue']);
  });

  it('rejects resume when passed as a string instead of an array', () => {
    expect(
      AgentDefinitionSchema.safeParse({ ...minimal, resume: '--continue' as unknown }).success,
    ).toBe(false);
  });

  it('verifies resume configuration on builtin agents', () => {
    const claude = BUILTIN_AGENTS.find((a) => a.id === 'claude');
    const codex = BUILTIN_AGENTS.find((a) => a.id === 'codex');
    const agy = BUILTIN_AGENTS.find((a) => a.id === 'agy');
    const openclaude = BUILTIN_AGENTS.find((a) => a.id === 'openclaude');
    const opencode = BUILTIN_AGENTS.find((a) => a.id === 'opencode');
    const kilo = BUILTIN_AGENTS.find((a) => a.id === 'kilo');
    const aider = BUILTIN_AGENTS.find((a) => a.id === 'aider');
    const cursor = BUILTIN_AGENTS.find((a) => a.id === 'cursor');
    const copilot = BUILTIN_AGENTS.find((a) => a.id === 'copilot');
    const cline = BUILTIN_AGENTS.find((a) => a.id === 'cline');
    const grok = BUILTIN_AGENTS.find((a) => a.id === 'grok');
    const goose = BUILTIN_AGENTS.find((a) => a.id === 'goose');

    expect(claude?.resume).toEqual(['--continue']);
    expect(codex?.resume).toEqual(['resume', '--last']);
    expect(agy?.resume).toEqual(['--continue']);
    expect(openclaude?.resume).toBeUndefined();
    expect(opencode?.resume).toEqual(['--continue']);
    expect(kilo?.resume).toEqual(['--continue']);
    expect(aider?.resume).toEqual(['--restore-chat-history']);
    expect(cursor?.resume).toEqual(['--continue']);
    expect(copilot?.resume).toEqual(['--continue']);
    expect(cline?.resume).toEqual(['--continue']);
    expect(grok?.resume).toEqual(['--continue']);
    expect(goose?.resume).toEqual(['session', '--resume']);
  });

  it('configures the install and update commands for antigravity', () => {
    const agy = BUILTIN_AGENTS.find((a) => a.id === 'agy');
    expect(agy?.install).toBe('curl -fsSL https://antigravity.google/cli/install.sh | bash');
    expect(agy?.update).toBe('curl -fsSL https://antigravity.google/cli/install.sh | bash');
  });

  it('installs copilot with the official curl script', () => {
    const copilot = BUILTIN_AGENTS.find((a) => a.id === 'copilot');
    expect(copilot?.install).toBe('curl -fsSL https://gh.io/copilot-install | bash');
    expect(copilot?.update).toBe('curl -fsSL https://gh.io/copilot-install | bash');
    expect(copilot?.uninstall).toBe('rm -f ~/.local/bin/copilot');
  });

  it('uses cursor-agent as the command for cursor CLI to prevent conflicts with other agents', () => {
    const cursor = BUILTIN_AGENTS.find((a) => a.id === 'cursor');
    expect(cursor?.command).toBe('cursor-agent');
    expect(cursor?.uninstall).toBe('rm -f ~/.local/bin/cursor-agent ~/.local/bin/agent');
  });

  it.each([
    ['icon', ''],
    ['install', ''],
  ])('rejects an empty %s', (field, value) => {
    expect(AgentDefinitionSchema.safeParse({ ...minimal, [field]: value }).success).toBe(false);
  });

  it('leaves activity absent rather than inventing it', () => {
    expect(AgentDefinitionSchema.parse(minimal).activity).toBeUndefined();
  });

  it('parses a valid activity marker pair', () => {
    const parsed = AgentDefinitionSchema.parse({
      ...minimal,
      activity: { thinking: 'thinking', frameEnd: 'done' },
    });
    expect(parsed.activity).toEqual({ thinking: 'thinking', frameEnd: 'done' });
  });

  it('parses the optional awaitingInput marker, and rejects an invalid one', () => {
    const parsed = AgentDefinitionSchema.parse({
      ...minimal,
      activity: { thinking: 'thinking', frameEnd: 'done', awaitingInput: 'choose' },
    });
    expect(parsed.activity?.awaitingInput).toBe('choose');
    expect(
      AgentDefinitionSchema.safeParse({
        ...minimal,
        activity: { thinking: 'thinking', frameEnd: 'done', awaitingInput: '(unclosed' },
      }).success,
    ).toBe(false);
  });

  it('rejects an activity marker that is not a valid regular expression', () => {
    expect(
      AgentDefinitionSchema.safeParse({
        ...minimal,
        activity: { thinking: '(unclosed', frameEnd: 'done' },
      }).success,
    ).toBe(false);
  });

  /*
    Phase 50 Theme F adds `agy` and `opencode`, both captured from a real
    session. `codex` stays unset — the local CLI needed an interactive
    `codex login` this pass had no business driving unattended — and the
    remaining six roster entries are `kilo`/`aider`/`cursor`/`copilot`/
    `cline`/`openclaude`, narrowed out by the phase doc itself: a marker set
    authored against a CLI nobody launches from a card or a loop is
    unverifiable.
  */
  it('carries claude, agy and opencode with an activity marker set among the builtins', () => {
    const withActivity = BUILTIN_AGENTS.filter((a) => a.activity !== undefined).map((a) => a.id);
    expect(withActivity).toEqual(['claude', 'agy', 'opencode']);
  });
});

describe('RegexSource', () => {
  it('accepts an ordinary pattern', () => {
    expect(RegexSource.safeParse('[a-z]+').success).toBe(true);
  });

  it('rejects a pattern that does not compile', () => {
    expect(RegexSource.safeParse('(unclosed').success).toBe(false);
  });

  it('rejects an empty string', () => {
    expect(RegexSource.safeParse('').success).toBe(false);
  });

  it('rejects a source over 200 characters', () => {
    expect(RegexSource.safeParse('a'.repeat(201)).success).toBe(false);
  });

  it('accepts a source at exactly 200 characters', () => {
    expect(RegexSource.safeParse('a'.repeat(200)).success).toBe(true);
  });

  it('rejects the classic catastrophic-backtracking shape', () => {
    expect(RegexSource.safeParse('([a-z]+)+$').success).toBe(false);
    expect(RegexSource.safeParse('(a*)*').success).toBe(false);
  });

  it('accepts an ordinary quantifier that is not nested inside another', () => {
    expect(RegexSource.safeParse('[a-z]+ done').success).toBe(true);
    expect(RegexSource.safeParse('(foo|bar)+').success).toBe(true);
  });
});

describe('SessionActivitySchema', () => {
  it.each(['thinking', 'waiting', 'idle'])('accepts %s', (value) => {
    expect(SessionActivitySchema.safeParse(value).success).toBe(true);
  });

  it('rejects an unrecognised value', () => {
    expect(SessionActivitySchema.safeParse('busy').success).toBe(false);
  });
});

/**
 * `agentIdMatchesKind` guarded one id when it was written. It now guards four,
 * and both directions have to hold for every one of them: an agent session
 * that cannot name its agent loses its mark AND starts a bare shell, and a
 * shell carrying an id paints a mark on a terminal running nothing.
 */
describe('agentIdMatchesKind, over the whole roster', () => {
  const base = { id: 's', title: 'repo', cwd: '/tmp', repoId: 'r', createdAt: 0 };

  it.each(BUILTIN_AGENTS.map((agent) => [agent.id] as const))(
    'accepts an agent session naming %s',
    (agentId) => {
      expect(TerminalSessionSchema.safeParse({ ...base, kind: 'agent', agentId }).success).toBe(
        true,
      );
    },
  );

  it.each(BUILTIN_AGENTS.map((agent) => [agent.id] as const))(
    'rejects a shell session carrying %s',
    (agentId) => {
      expect(TerminalSessionSchema.safeParse({ ...base, kind: 'shell', agentId }).success).toBe(
        false,
      );
    },
  );

  it('rejects an agent session that names nobody', () => {
    expect(TerminalSessionSchema.safeParse({ ...base, kind: 'agent' }).success).toBe(false);
  });

  it('accepts a plain shell', () => {
    expect(TerminalSessionSchema.safeParse({ ...base, kind: 'shell' }).success).toBe(true);
  });

  it('accepts asleep: true or asleep: false or undefined', () => {
    expect(
      TerminalSessionSchema.safeParse({ ...base, kind: 'shell', asleep: true }).success,
    ).toBe(true);
    expect(
      TerminalSessionSchema.safeParse({ ...base, kind: 'shell', asleep: false }).success,
    ).toBe(true);
    expect(
      TerminalSessionSchema.safeParse({ ...base, kind: 'shell' }).success,
    ).toBe(true);
  });
});

/** Compile-time proof the optional fields are on the exported type, not just the schema. */
const _typed: AgentDefinition = {
  id: 'x',
  label: 'X',
  command: 'x',
  args: [],
  accent: '#000000',
  icon: 'x',
  install: 'npm i -g x',
  activity: { thinking: 'thinking', frameEnd: 'done' },
};
void _typed;

/**
 * The shape `agent.list()` answers with, pinned.
 *
 * Both renderer consumers — the terminal's `+` menu and the Settings ▸ Terminal
 * roster — read this through one react-query entry, and React Query keys by KEY
 * rather than by query function: two observers on `['agents']` share whichever
 * answer landed first. A change to this shape that only one caller learned
 * about is therefore a runtime crash in the other, and nothing in TypeScript
 * sees it coming.
 */
describe('AgentListResponse', () => {
  it('carries the roster and a status list beside it', () => {
    const parsed = AgentListResponse.parse({
      agents: [...BUILTIN_AGENTS],
      status: [{ id: 'claude', installed: true, resolvedPath: '/usr/local/bin/claude' }],
    });

    expect(parsed.agents).toHaveLength(BUILTIN_AGENTS.length);
    expect(parsed.status[0]?.installed).toBe(true);
  });

  /**
   * Shorter than `agents`, or empty outright — an agent the probe could not
   * reach is omitted, and a probe that has not answered yet ships nothing. Both
   * mean "assume installed" to the renderer, which is why neither may be a
   * validation error.
   */
  it('accepts a status list shorter than the roster, and an absent one', () => {
    expect(AgentListResponse.parse({ agents: [...BUILTIN_AGENTS], status: [] }).status).toEqual([]);
    expect(AgentListResponse.parse({ agents: [...BUILTIN_AGENTS] }).status).toEqual([]);
  });

  it('keeps installed and resolvedPath independent — an install need not be a file', () => {
    const parsed = AgentStatusSchema.parse({ id: 'claude', installed: true, resolvedPath: null });

    expect(parsed).toEqual({ id: 'claude', installed: true, resolvedPath: null });
  });

  it('parses version on AgentStatusSchema when present', () => {
    const parsed = AgentStatusSchema.parse({
      id: 'claude',
      installed: true,
      resolvedPath: '/usr/local/bin/claude',
      version: '2.1.269',
    });
    expect(parsed.version).toBe('2.1.269');
  });
});

/**
 * `'kanban'` and `taskRef` (Phase 41 Theme D) — the exact pair the phase doc
 * worried would silently disappear: `TerminalSessionSchema` closes with
 * `.superRefine`, so a new field has to be added inside the object literal
 * rather than by `.extend()`, and `TerminalSaveRequest` has to actually carry
 * it through zod's own unknown-key strip at the IPC boundary.
 */
describe('the kanban surface and taskRef', () => {
  const BASE = {
    id: 's1',
    kind: 'shell' as const,
    title: 'midnite-studio',
    cwd: '/repo',
    repoId: 'r1',
    createdAt: 1,
  };

  it('accepts kanban alongside main and fab', () => {
    expect(TerminalSurfaceSchema.options).toEqual(['main', 'fab', 'kanban', 'output']);
  });

  it('parses a kanban session carrying a taskRef', () => {
    const parsed = TerminalSessionSchema.parse({
      ...BASE,
      surface: 'kanban',
      taskRef: { projectId: 'PVT_1', itemId: 'PVTI_1' },
    });

    expect(parsed.taskRef).toEqual({ projectId: 'PVT_1', itemId: 'PVTI_1' });
  });

  it('a session with no taskRef parses exactly as before — the field is optional', () => {
    const parsed = TerminalSessionSchema.parse(BASE);

    expect('taskRef' in parsed).toBe(false);
  });

  /**
   * This is the assertion that catches the exact zod-strip the doc names:
   * `TerminalSaveRequest = z.object({ session: TerminalSessionSchema })`
   * parses `session` through the schema, and zod drops any field the schema
   * does not declare. If `taskRef` had been added only to the renderer's own
   * type and not to `TerminalSessionSchema` itself, this would fail with
   * `taskRef` silently missing from the parsed output — never a thrown error.
   */
  it('taskRef survives TerminalSaveRequest — the IPC boundary the save handler parses through', () => {
    const parsed = TerminalSaveRequest.parse({
      session: { ...BASE, surface: 'kanban', taskRef: { projectId: 'PVT_1', itemId: 'PVTI_1' } },
    });

    expect(parsed.session.taskRef).toEqual({ projectId: 'PVT_1', itemId: 'PVTI_1' });
  });

  it('parses an agent session carrying an agentConversationId', () => {
    const parsed = TerminalSessionSchema.parse({
      ...BASE,
      kind: 'agent',
      agentId: 'claude',
      agentConversationId: '12345678-1234-1234-1234-123456789abc',
    });

    expect(parsed.agentConversationId).toBe('12345678-1234-1234-1234-123456789abc');
  });

  it('a session with no agentConversationId parses exactly as before — the field is optional', () => {
    const parsed = TerminalSessionSchema.parse(BASE);

    expect('agentConversationId' in parsed).toBe(false);
  });

  it('agentConversationId survives TerminalSaveRequest', () => {
    const parsed = TerminalSaveRequest.parse({
      session: {
        ...BASE,
        kind: 'agent',
        agentId: 'claude',
        agentConversationId: '12345678-1234-1234-1234-123456789abc',
      },
    });

    expect(parsed.session.agentConversationId).toBe('12345678-1234-1234-1234-123456789abc');
  });
});

describe('buildResumeCommand (Phase 86 Theme C)', () => {
  const claude = BUILTIN_AGENTS.find((a) => a.id === 'claude')!;
  const codex = BUILTIN_AGENTS.find((a) => a.id === 'codex')!;
  const cursor = BUILTIN_AGENTS.find((a) => a.id === 'cursor')!;
  const agy = BUILTIN_AGENTS.find((a) => a.id === 'agy')!;

  describe('exact conversation ID support', () => {
    it('returns [--resume, id] for claude when conversationId is provided', () => {
      expect(buildResumeCommand(claude, 'b6f784d3-9702-4202-8d5e-ab7344aac211')).toEqual([
        '--resume',
        'b6f784d3-9702-4202-8d5e-ab7344aac211',
      ]);
    });

    it('returns [resume, id] for codex when conversationId is provided', () => {
      expect(buildResumeCommand(codex, 'rollout-12345678')).toEqual([
        'resume',
        'rollout-12345678',
      ]);
    });

    it('returns [--conversation, id] for agy when conversationId is provided', () => {
      expect(buildResumeCommand(agy, '50ed5e0a-230d-4806-aaf1-21fc70805e27')).toEqual([
        '--conversation',
        '50ed5e0a-230d-4806-aaf1-21fc70805e27',
      ]);
    });

    it('trims whitespace around conversationId', () => {
      expect(buildResumeCommand(claude, '  trimmed-uuid  ')).toEqual([
        '--resume',
        'trimmed-uuid',
      ]);
    });
  });

  describe('fallback to agent.resume args', () => {
    it('falls back to claude.resume when conversationId is absent or blank', () => {
      expect(buildResumeCommand(claude)).toEqual(['--continue']);
      expect(buildResumeCommand(claude, undefined)).toEqual(['--continue']);
      expect(buildResumeCommand(claude, null)).toEqual(['--continue']);
      expect(buildResumeCommand(claude, '')).toEqual(['--continue']);
      expect(buildResumeCommand(claude, '   ')).toEqual(['--continue']);
    });

    it('falls back to codex.resume when conversationId is absent or blank', () => {
      expect(buildResumeCommand(codex)).toEqual(['resume', '--last']);
      expect(buildResumeCommand(codex, null)).toEqual(['resume', '--last']);
      expect(buildResumeCommand(codex, '')).toEqual(['resume', '--last']);
    });

    it('falls back to agy.resume when conversationId is absent or blank', () => {
      expect(buildResumeCommand(agy)).toEqual(['--continue']);
      expect(buildResumeCommand(agy, null)).toEqual(['--continue']);
      expect(buildResumeCommand(agy, '')).toEqual(['--continue']);
      expect(buildResumeCommand(agy, '   ')).toEqual(['--continue']);
    });

    it('returns agent.resume for agents without exact ID support even if conversationId is given', () => {
      expect(buildResumeCommand(cursor, 'some-uuid')).toEqual(['--continue']);
      expect(buildResumeCommand(cursor, null)).toEqual(['--continue']);
    });
  });

  describe('no-resume (null) case', () => {
    it('returns null for an agent with no resume defined or empty resume array', () => {
      const customNoResume: AgentDefinition = {
        id: 'custom',
        label: 'Custom',
        command: 'custom',
        args: [],
        accent: '#000',
      };
      expect(buildResumeCommand(customNoResume)).toBeNull();
      expect(buildResumeCommand(customNoResume, 'uuid')).toBeNull();

      const customEmptyResume: AgentDefinition = {
        ...customNoResume,
        resume: [],
      };
      expect(buildResumeCommand(customEmptyResume)).toBeNull();
      expect(buildResumeCommand(customEmptyResume, 'uuid')).toBeNull();
    });
  });
});

describe('formatShellResumeCommand', () => {
  const claude = BUILTIN_AGENTS.find((a) => a.id === 'claude')!;
  const codex = BUILTIN_AGENTS.find((a) => a.id === 'codex')!;
  const agy = BUILTIN_AGENTS.find((a) => a.id === 'agy')!;

  it('quotes only arguments containing whitespace, quotes, or metacharacters', () => {
    expect(quotePosixArg('/Users/me/repo')).toBe('/Users/me/repo');
    expect(quotePosixArg('b6f784d3-9702-4202-8d5e-ab7344aac211')).toBe(
      'b6f784d3-9702-4202-8d5e-ab7344aac211',
    );
    expect(quotePosixArg("/Users/me/My Repo's")).toBe("'/Users/me/My Repo'\\''s'");
    expect(quotePosixArg('')).toBe("''");
  });

  it('formats claude, codex, and agy with exact conversation IDs', () => {
    expect(
      formatShellResumeCommand('/repo', claude, 'b6f784d3-9702-4202-8d5e-ab7344aac211'),
    ).toBe('cd /repo && claude --resume b6f784d3-9702-4202-8d5e-ab7344aac211');
    expect(formatShellResumeCommand('/repo', codex, 'rollout-12345678')).toBe(
      'cd /repo && codex resume rollout-12345678',
    );
    expect(
      formatShellResumeCommand('/repo', agy, '50ed5e0a-230d-4806-aaf1-21fc70805e27'),
    ).toBe('cd /repo && agy --conversation 50ed5e0a-230d-4806-aaf1-21fc70805e27');
  });

  it('formats agy without UUID using --continue and shell without agent command', () => {
    expect(formatShellResumeCommand('/repo', agy, null)).toBe('cd /repo && agy --continue');
    expect(formatShellResumeCommand('/repo', null, null)).toBe('cd /repo');
  });

  it('safely quotes cwd with spaces and single quotes', () => {
    expect(formatShellResumeCommand("/tmp/my 'repo' dir", claude, 'abc-123')).toBe(
      "cd '/tmp/my '\\''repo'\\'' dir' && claude --resume abc-123",
    );
  });
});

describe('backends (Phase 96 Theme H)', () => {
  const OLLAMA_BACKED = ['claude', 'codex', 'cline', 'opencode', 'copilot'];

  it('lists ollama on exactly the five agents this theme wires', () => {
    for (const agent of BUILTIN_AGENTS) {
      if (OLLAMA_BACKED.includes(agent.id)) {
        expect(agent.backends).toEqual(['ollama']);
      } else {
        expect(agent.backends).toBeUndefined();
      }
    }
  });

  it('AgentDefinitionSchema rejects a backend outside the known set', () => {
    const invalid = {
      id: 'x',
      label: 'X',
      command: 'x',
      args: [],
      accent: '#000',
      backends: ['vllm'],
    };
    expect(AgentDefinitionSchema.safeParse(invalid).success).toBe(false);
  });

  it('TerminalSessionSchema accepts an Ollama-backed session', () => {
    const session = {
      id: 's1',
      kind: 'agent' as const,
      agentId: 'claude',
      title: 'midnite-studio',
      cwd: '/repo',
      repoId: 'r1',
      createdAt: 0,
      backend: 'ollama' as const,
      ollamaModel: 'qwen3:14b',
    };
    expect(TerminalSessionSchema.safeParse(session).success).toBe(true);
  });

  it('TerminalSessionSchema still accepts a session with neither field (native, the default)', () => {
    const session = {
      id: 's1',
      kind: 'shell' as const,
      title: 'midnite-studio',
      cwd: '/repo',
      repoId: 'r1',
      createdAt: 0,
    };
    const parsed = TerminalSessionSchema.safeParse(session);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.backend).toBeUndefined();
      expect(parsed.data.ollamaModel).toBeUndefined();
    }
  });

  it('TerminalSessionSchema rejects an unknown backend value', () => {
    const session = {
      id: 's1',
      kind: 'agent' as const,
      agentId: 'claude',
      title: 'midnite-studio',
      cwd: '/repo',
      repoId: 'r1',
      createdAt: 0,
      backend: 'vllm',
    };
    expect(TerminalSessionSchema.safeParse(session).success).toBe(false);
  });
});


describe('the session app (Phase 123 Theme E)', () => {
  const base = { id: 's-1', kind: 'shell', title: 'midnite', cwd: '/repos/midnite', repoId: 'repo:midnite', createdAt: 1 };

  it('parses a record written before the field existed as Studio', () => {
    const session = TerminalSessionSchema.parse(base);
    expect(session.appId).toBeUndefined();
    expect(sessionAppId(session)).toBe('studio');
  });

  it('keeps an app that stamped itself, and rejects one that is not a suite app', () => {
    expect(sessionAppId(TerminalSessionSchema.parse({ ...base, appId: 'browser' }))).toBe('browser');
    expect(TerminalSessionSchema.safeParse({ ...base, appId: 'launcher' }).success).toBe(false);
  });
});

describe('unified session view on TerminalSessionSchema (Phase 146 Theme A)', () => {
  const base = { id: 's-1', kind: 'agent' as const, agentId: 'claude', title: 'midnite', cwd: '/repos/midnite', repoId: 'repo:midnite', createdAt: 1 };

  it('keeps linkedChatId and preferredView optional for backwards compatibility', () => {
    const parsed = TerminalSessionSchema.parse(base);
    expect(parsed.linkedChatId).toBeUndefined();
    expect(parsed.preferredView).toBeUndefined();
  });

  it('accepts linkedChatId and preferredView when set and rejects invalid values', () => {
    const parsed = TerminalSessionSchema.parse({
      ...base,
      linkedChatId: 'chat-123',
      preferredView: 'chat',
    });
    expect(parsed.linkedChatId).toBe('chat-123');
    expect(parsed.preferredView).toBe('chat');

    expect(TerminalSessionSchema.safeParse({ ...base, linkedChatId: '' }).success).toBe(false);
    expect(TerminalSessionSchema.safeParse({ ...base, preferredView: 'invalid' }).success).toBe(false);
  });
});
