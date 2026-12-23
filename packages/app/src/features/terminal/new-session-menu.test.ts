import { BUILTIN_AGENTS, createBlankAgentProfile, type AgentProfile, type AgentStatus } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import {
  AntigravityIcon,
  ClaudeIcon,
  CodexIcon,
  GrokIcon,
  OpenClaudeIcon,
  OpenCodeIcon,
  resolveAgentIcon,
} from '../../components/icons';
import {
  BASE_CLI_NOT_FOUND,
  buildAgentSections,
  NO_WORKTREE,
  PROPRIETARY_IDS,
  type AgentRow,
  type AgentSection,
  type MenuRow,
} from './new-session-menu';

/**
 * Four cases, and each one greys the roster out for a different reason:
 * everything installed, one agent missing (OpenClaude is the live example —
 * the others are on the PATH of the machine this was written on), nothing
 * installed, and no worktree selected, where every row is dead for a reason
 * that has nothing to do with what is installed.
 */

const agents = [...BUILTIN_AGENTS];

const allInstalled: AgentStatus[] = agents.map((a) => ({
  id: a.id,
  installed: true,
  resolvedPath: `/usr/local/bin/${a.command}`,
}));

const build = (over: Partial<Parameters<typeof buildAgentSections>[0]> = {}) =>
  buildAgentSections({
    agents,
    status: allInstalled,
    hasWorktree: true,
    resolveIcon: resolveAgentIcon,
    ...over,
  });

type RosterSection = Extract<AgentSection, { rows: AgentRow[] }>;

const section = (sections: AgentSection[], id: 'proprietary' | 'open-source' | 'local') =>
  sections.find((s): s is RosterSection => s.id === id);

const row = (sections: AgentSection[], label: string) =>
  sections.flatMap((s) => s.rows as MenuRow[]).find((r): r is AgentRow => r.kind === 'agent' && r.agent.label === label);

describe('buildAgentSections — everything installed', () => {
  it('splits the roster into a Proprietary section and an Open Source one, in that order', () => {
    const sections = build();

    expect(sections.map((s) => s.id)).toEqual(['proprietary', 'open-source']);
    expect(sections.map((s) => s.label)).toEqual(['Proprietary', 'Open Source']);
  });

  it('puts every PROPRIETARY_IDS member in the proprietary section and nothing else', () => {
    const sections = build();

    expect(section(sections, 'proprietary')?.rows.map((r) => r.agent.id)).toEqual(
      agents.filter((a) => PROPRIETARY_IDS.has(a.id)).map((a) => a.id),
    );
    expect(section(sections, 'open-source')?.rows.map((r) => r.agent.id)).toEqual(
      agents.filter((a) => !PROPRIETARY_IDS.has(a.id)).map((a) => a.id),
    );
  });

  /**
   * The two new entries: Grok is xAI's own CLI, proprietary like Claude,
   * Codex, Cursor and Copilot; Goose is Block's open-source agent and lands
   * in Open Source purely by NOT being in `PROPRIETARY_IDS` — that absence is
   * what makes a roster entry "open source" in this menu.
   */
  it('lands Grok in Proprietary and Goose in Open Source', () => {
    const sections = build();

    expect(section(sections, 'proprietary')?.rows.map((r) => r.agent.id)).toContain('grok');
    expect(section(sections, 'open-source')?.rows.map((r) => r.agent.id)).toContain('goose');
    expect(section(sections, 'proprietary')?.rows.map((r) => r.agent.id)).not.toContain('goose');
    expect(section(sections, 'open-source')?.rows.map((r) => r.agent.id)).not.toContain('grok');
  });

  it('gives every row an icon', () => {
    const sections = build();
    for (const s of sections) for (const r of s.rows as AgentRow[]) expect(r.icon).toBeDefined();
  });

  it('resolves each agent to its own mark rather than to Claude multiple times', () => {
    const sections = build();

    expect(row(sections, 'Claude')?.icon).toBe(ClaudeIcon);
    expect(row(sections, 'Antigravity')?.icon).toBe(AntigravityIcon);
    expect(row(sections, 'Codex')?.icon).toBe(CodexIcon);
    expect(row(sections, 'OpenClaude')?.icon).toBe(OpenClaudeIcon);
    expect(row(sections, 'OpenCode')?.icon).toBe(OpenCodeIcon);
    expect(row(sections, 'Grok')?.icon).toBe(GrokIcon);
  });

  it('paints a live row in the agent brand accent', () => {
    const sections = build();

    expect(row(sections, 'Claude')?.iconStyle).toEqual({ color: '#D97757' });
    expect(row(sections, 'Codex')?.iconStyle).toEqual({ color: '#10A37F' });
    expect(row(sections, 'OpenCode')?.iconStyle).toEqual({ color: '#03B000' });
    expect(row(sections, 'Grok')?.iconStyle).toEqual({ color: '#000000' });
    expect(row(sections, 'Goose')?.iconStyle).toEqual({ color: '#2E7D32' });
  });

  it('leaves every row enabled', () => {
    const sections = build();
    for (const s of sections) for (const r of s.rows as AgentRow[]) expect(r.disabled).toBe(false);
  });
});

describe('buildAgentSections — one agent uninstalled', () => {
  const status = allInstalled.map((s) =>
    s.id === 'openclaude' ? { ...s, installed: false, resolvedPath: null } : s,
  );

  /**
   * A missing agent is `unconfigured`, not `disabled` — its row stays a real,
   * clickable button (the picker routes the click to Settings ▸ Agents
   * rather than starting a session). `disabled` is reserved for the
   * worktree case below, where a row is truly inert.
   */
  it('marks only the missing one unconfigured, and disables neither', () => {
    const sections = build({ status });

    expect(row(sections, 'OpenClaude')?.unconfigured).toBe(true);
    expect(row(sections, 'OpenClaude')?.disabled).toBe(false);
    expect(row(sections, 'Codex')?.unconfigured).toBe(false);
    expect(row(sections, 'Codex')?.disabled).toBe(false);
  });

  /**
   * A session that would open and immediately print `command not found` becomes
   * an explanation instead. That is the entire point of `install`.
   */
  it("says how to install it, in the roster's own words", () => {
    expect(row(build({ status }), 'OpenClaude')?.disabledReason).toBe(
      'npm i -g @gitlawb/openclaude',
    );
  });

  it('drops the accent on a dead row, so grey means unavailable', () => {
    expect(row(build({ status }), 'OpenClaude')?.iconStyle).toBeUndefined();
  });

  it('still gives the dead row its mark — it is unavailable, not unknown', () => {
    expect(row(build({ status }), 'OpenClaude')?.icon).toBe(OpenClaudeIcon);
  });

  it('falls back to a sentence when a user-added agent has no install hint', () => {
    const custom = {
      id: 'custom-agent',
      label: 'Custom Agent',
      command: 'custom-agent',
      args: [],
      accent: '#14B8A6',
    };
    const sections = build({
      agents: [custom],
      status: [{ id: 'custom-agent', installed: false, resolvedPath: null }],
    });

    expect(row(sections, 'Custom Agent')?.disabledReason).toContain('custom-agent');
  });
});

describe('buildAgentSections — probe still checking', () => {
  it('marks an unanswered agent "checking" without greying it', () => {
    const rows = build({ status: [], probe: 'checking' }).flatMap((s) => s.rows as AgentRow[]);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.checking).toBe(true);
      expect(row.unconfigured).toBe(false);
    }
  });

  it('does not say checking once answered, nor for an unknown probe', () => {
    expect(build({ probe: 'ready' }).flatMap((s) => s.rows as AgentRow[]).some((r) => r.checking)).toBe(false);
    expect(
      build({ status: [], probe: 'unknown' })
        .flatMap((s) => s.rows as AgentRow[])
        .some((r) => r.checking),
    ).toBe(false);
  });
});

describe('buildAgentSections — nothing installed', () => {
  const status: AgentStatus[] = agents.map((a) => ({
    id: a.id,
    installed: false,
    resolvedPath: null,
  }));

  it('marks every agent unconfigured, none disabled (a worktree is still selected)', () => {
    const sections = build({ status });

    for (const a of agents) {
      expect(row(sections, a.label)?.unconfigured).toBe(true);
      expect(row(sections, a.label)?.disabled).toBe(false);
    }
  });

  it('gives each of them its own hint rather than one shared message', () => {
    const sections = build({ status });
    const reasons = agents.map((a) => row(sections, a.label)?.disabledReason);

    expect(new Set(reasons).size).toBe(agents.length);
  });
});

describe('buildAgentSections — no worktree selected', () => {
  it('disables every row and says why', () => {
    const sections = build({ hasWorktree: false });

    for (const s of sections) {
      for (const r of s.rows as AgentRow[]) {
        expect(r.disabled).toBe(true);
        expect(r.disabledReason).toBe(NO_WORKTREE);
      }
    }
  });

  /**
   * The worktree reason wins over the install hint. There is nowhere to open a
   * session at all, so telling the user how to install OpenClaude would answer
   * a question they have not reached yet.
   */
  it('says so even for an agent that is also missing', () => {
    const status = allInstalled.map((s) =>
      s.id === 'openclaude' ? { ...s, installed: false, resolvedPath: null } : s,
    );
    const sections = build({ hasWorktree: false, status });

    expect(row(sections, 'OpenClaude')?.disabledReason).toBe(NO_WORKTREE);
  });
});

describe('buildAgentSections — an unprobed roster', () => {
  /**
   * The failure posture, and the one that matters most: a probe that could not
   * answer omits the agent, and absent means "assume it works". A slow rc file
   * must never be the reason `claude` is greyed out on a machine it is
   * installed on.
   */
  it('leaves an agent with no status enabled', () => {
    const sections = build({ status: [] });

    for (const s of sections) {
      for (const r of s.rows as AgentRow[]) {
        expect(r.disabled).toBe(false);
        expect(r.disabledReason).toBeUndefined();
      }
    }
  });

  it('marks unconfigured only the agents the probe actually answered for', () => {
    const sections = build({
      status: [{ id: 'openclaude', installed: false, resolvedPath: null }],
    });

    expect(row(sections, 'OpenClaude')?.unconfigured).toBe(true);
    expect(row(sections, 'Claude')?.unconfigured).toBe(false);
    expect(row(sections, 'Antigravity')?.unconfigured).toBe(false);
  });
});

describe('buildAgentSections — an empty roster', () => {
  it('returns no sections at all', () => {
    expect(build({ agents: [], status: [] })).toEqual([]);
  });
});

describe('buildAgentSections — a roster with only one side represented', () => {
  it('omits the other section entirely rather than returning it empty', () => {
    const onlyOpenSource = agents.filter((a) => !PROPRIETARY_IDS.has(a.id));
    const sections = build({ agents: onlyOpenSource, status: [] });

    expect(sections.map((s) => s.id)).toEqual(['open-source']);
  });
});

describe('buildAgentSections — custom agents (Phase 154)', () => {
  const profile = (name: string, baseAgentId: string, accent = '#8b5cf6'): AgentProfile => ({
    ...createBlankAgentProfile(),
    id: `ap-${name.toLowerCase()}`,
    name,
    baseAgentId,
    accent,
  });
  const profiles = [profile('Reviewer', 'claude', '#112233'), profile('Architect', 'codex'), profile('Ghost', 'nope')];
  const custom = (sections: AgentSection[]) => sections.find((s) => s.id === 'custom');

  it('puts "Your agents" first, sorted by name, keyed apart from the roster', () => {
    const sections = build({ profiles });
    expect(sections.map((s) => s.id)).toEqual(['custom', 'proprietary', 'open-source']);
    expect(custom(sections)?.label).toBe('Your agents');
    const rows = custom(sections)?.rows ?? [];
    expect(rows.map((r) => (r.kind === 'profile' ? r.profile.name : ''))).toEqual(['Architect', 'Ghost', 'Reviewer']);
    expect(rows.map((r) => r.key)).toEqual(['profile:ap-architect', 'profile:ap-ghost', 'profile:ap-reviewer']);
  });

  it('paints a live row in the profile accent and names its base CLI', () => {
    const reviewer = custom(build({ profiles }))?.rows.find((r) => r.kind === 'profile' && r.profile.name === 'Reviewer');
    expect(reviewer).toMatchObject({ disabled: false, iconStyle: { color: '#112233' } });
    expect(reviewer?.kind === 'profile' ? reviewer.agent?.label : undefined).toBe('Claude');
  });

  it('disables a row whose base is missing from the roster, or not installed, and says which', () => {
    const status = allInstalled.map((s) => (s.id === 'codex' ? { ...s, installed: false } : s));
    const rows = custom(build({ profiles, status }))?.rows ?? [];
    const byName = (name: string) => rows.find((r) => r.kind === 'profile' && r.profile.name === name);
    expect(byName('Ghost')).toMatchObject({ disabled: true, disabledReason: BASE_CLI_NOT_FOUND, iconStyle: undefined });
    expect(byName('Architect')).toMatchObject({ disabled: true, disabledReason: 'Codex is not installed' });
    expect(byName('Reviewer')).toMatchObject({ disabled: false, disabledReason: undefined });
  });

  it('says no worktree first, like every other row', () => {
    const rows = custom(build({ profiles, hasWorktree: false }))?.rows ?? [];
    expect(rows.every((r) => r.disabled && r.disabledReason === NO_WORKTREE)).toBe(true);
  });

  it('has no section without profiles', () => {
    expect(build({ profiles: [] }).map((s) => s.id)).toEqual(['proprietary', 'open-source']);
  });
});

describe('buildAgentSections — Local (Ollama)', () => {
  it('omits Local when localModels is undefined', () => {
    expect(build().map((s) => s.id)).toEqual(['proprietary', 'open-source']);
  });

  it('includes Ollama plus each local model with its resolved icon or SiOllama fallback', () => {
    const sections = build({
      localModels: [
        { name: 'qwen3:14b', icon: 'SiQwen', accent: '#615CED' },
        { name: 'custom-model:latest' },
      ],
    });
    const local = sections.find((s) => s.id === 'local');
    expect(local?.label).toBe('Local');
    const rows = (local?.rows ?? []) as AgentRow[];
    expect(rows.map((r) => r.agent.label)).toEqual(['Ollama', 'qwen3:14b', 'custom-model:latest']);
    expect(rows[0]?.agent.command).toBe('ollama');
    expect(rows[0]?.agent.args).toEqual([]);
    expect(rows[0]?.agent.icon).toBe('SiOllama');
    expect(rows[1]?.agent.args).toEqual(['run', 'qwen3:14b']);
    expect(rows[1]?.agent.icon).toBe('SiQwen');
    expect(rows[1]?.iconStyle).toEqual({ color: '#615CED' });
    expect(rows[2]?.agent.args).toEqual(['run', 'custom-model:latest']);
    expect(rows[2]?.agent.icon).toBe('SiOllama');
  });

  it('opens Local rows in the preferred coding CLI, on the row model or the default one', () => {
    const argsFor = (localLaunch: { cli: 'claude' | null; defaultModel: string | null }) =>
      ((build({ localModels: [{ name: 'qwen3:14b' }], localLaunch }).find((s) => s.id === 'local')?.rows ??
        []) as AgentRow[]).map((r) => r.agent.args);
    expect(argsFor({ cli: 'claude', defaultModel: 'gemma4' })).toEqual([
      ['launch', 'claude', '--model', 'gemma4'],
      ['launch', 'claude', '--model', 'qwen3:14b'],
    ]);
    // Without a default model Ollama asks for one; without a CLI the bare row stays Ollama's menu.
    expect(argsFor({ cli: 'claude', defaultModel: null })[0]).toEqual(['launch', 'claude']);
    expect(argsFor({ cli: null, defaultModel: 'gemma4' })).toEqual([[], ['run', 'qwen3:14b']]);
  });

  it('points every Local row at the configured Ollama host', () => {
    const rows = (build({
      localModels: [{ name: 'qwen3:14b' }],
      localLaunch: { cli: 'claude', defaultModel: null, host: '10.0.0.5:11434' },
    }).find((s) => s.id === 'local')?.rows ?? []) as AgentRow[];
    expect(rows.map((r) => r.agent.command)).toEqual(Array(2).fill('OLLAMA_HOST=10.0.0.5:11434 ollama'));
  });

  it('disables Local rows when no worktree is selected', () => {
    const sections = build({
      hasWorktree: false,
      localModels: [{ name: 'llama3.2:latest', icon: 'SiMeta', accent: '#0467DF' }],
    });
    const local = sections.find((s) => s.id === 'local');
    const rows = (local?.rows ?? []) as AgentRow[];
    expect(rows.every((r) => r.disabled && r.disabledReason === NO_WORKTREE && r.iconStyle === undefined)).toBe(true);
  });
});
