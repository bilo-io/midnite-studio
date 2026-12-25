/**
 * Terminal sessions and the coding agents that can run inside them.
 *
 * A *session* is the durable half of a terminal: an id, where it runs, and what
 * it is. The pty is the disposable half — it dies with the app, and a restored
 * session comes back with no process at all until the user asks for one. The two
 * are kept apart deliberately: `pty:*` owns the process, `terminal:*` owns the
 * record.
 */
import { z } from 'zod';

import { UnifiedSessionViewModeSchema } from './chats';
import { SuiteAppIdSchema, type SuiteAppId } from './suite-apps';

/**
 * What a session is.
 *
 * `agent` differs from `shell` only in that something was typed into it on
 * startup — the pty is a login shell either way (see `initialInput` on
 * `PtyCreateRequest` for why).
 */
export const TerminalSessionKindSchema = z.enum(['shell', 'agent']);
export type TerminalSessionKind = z.infer<typeof TerminalSessionKindSchema>;

/**
 * Which surface owns a session's rendering (Phase 35, Phase 41).
 *
 * `main` — the terminal panel and its session list, as ever. `fab` — a FAB
 * loop tab: rendered inside the FAB panel only, filtered OUT of the main
 * panel's stack and the session list entirely. `kanban` — launched from a
 * Projects board card (Phase 41): same filtering as `fab`, plus a `taskRef`
 * binding it back to the card that started it. One flat store still holds
 * all three, so persistence (`terminals.json`), the broker's restart
 * survival and the activity pipeline all apply unchanged.
 *
 * `output` is the exception: a read-only tab main streams text into (a Guardian
 * action's run). It has no pty and takes no input, the panel lists it, and it
 * is never written to `terminals.json` or the session history.
 *
 * Optional with `main` as the implied default, so every `terminals.json`
 * written before this field existed parses — and reads — exactly as before.
 */
export const TerminalSurfaceSchema = z.enum(['main', 'fab', 'kanban', 'output']);
export type TerminalSurface = z.infer<typeof TerminalSurfaceSchema>;

/**
 * What a live agent session appears to be doing, guessed from its own output.
 *
 * There is no channel that tells the app this directly — an agent CLI is just a
 * process writing bytes to a pty — so it is inferred from the same markers a
 * human reads off the screen. Crosses the wire (`mstudio:pty:activity`), which is
 * why it lives here rather than in the renderer's own `terminal-store.ts` —
 * that module re-exports this type so no renderer import has to change.
 *
 * The three rungs, and what each earns in the session list:
 * - `thinking` — the agent is executing a turn (spinner tell seen). Spinner.
 * - `waiting` — the agent has put a QUESTION to the user — an option sheet, a
 *   permission prompt — and is blocked on their answer. Ellipsis.
 * - `idle` — at its input prompt, neither executing nor asking. Blinking
 *   caret; the default state of a live agent.
 */
export const SessionActivitySchema = z.enum(['thinking', 'waiting', 'idle']);
export type SessionActivity = z.infer<typeof SessionActivitySchema>;

/**
 * The classic catastrophic-backtracking shape: a quantified group nested
 * inside another quantifier — `(a+)+`, `(a*)*`, `([a-z]+)+$`. A length cap and
 * a per-call time budget both help *after* a slow match has already started,
 * but main's activity detector runs synchronously on the pty data hot path —
 * one call into a truly exponential pattern can hang the whole process before
 * either defense gets a chance to react. This heuristic cannot catch every
 * ReDoS shape (that is undecidable in general), but it catches the one the
 * detector's own time-budget test is modelled on.
 */
const NESTED_QUANTIFIER = /\([^()]*[+*][^()]*\)[+*]/;

/**
 * A regular expression an agent's roster entry supplies, compiled at load time
 * rather than trusted as a literal.
 *
 * `agents.json` is a file a user hand-edits, and a pattern that reaches
 * `RegExp` unchecked is either a crash (invalid syntax) or a hang (catastrophic
 * backtracking against live pty output). The length cap, the compile check and
 * the nested-quantifier refusal all run at *parse* time, so a malformed or
 * dangerous entry is rejected the same way every other bad field in this file
 * is — before it ever reaches a hot path.
 */
export const RegexSource = z
  .string()
  .min(1)
  .max(200)
  .refine(
    (source) => {
      try {
        new RegExp(source, 'i');
        return true;
      } catch {
        return false;
      }
    },
    { message: 'not a valid regular expression' },
  )
  .refine((source) => !NESTED_QUANTIFIER.test(source), {
    message: 'looks like a catastrophic-backtracking pattern (a quantifier nested inside another)',
  });

/**
 * A coding agent the `+` menu can start.
 *
 * `accent` is the agent's brand colour and `icon` is the key to its mark. Both
 * live in the descriptor rather than in the component because the roster is
 * user-extensible — a hard-coded switch in the renderer would mean a new agent
 * needs a rebuild, which is exactly the bargain `BUILTIN_AGENTS` promises and
 * the renderer spent a phase not keeping.
 *
 * Note what is *absent*: whether the command is actually on this machine. That
 * is a runtime fact about the host, not a property of the roster, and it
 * travels beside these objects as {@link AgentStatusSchema} — so this schema
 * stays exactly the shape `agents.json` is validated against.
 */
export const AGENT_MODES = ['cli', 'api', 'both', 'none'] as const;
export const AgentModeSchema = z.enum(AGENT_MODES);
export type AgentMode = z.infer<typeof AgentModeSchema>;
export const DEFAULT_AGENT_MODE: AgentMode = 'both';

/**
 * Commit signature identity for an agent CLI (Phase 78 Theme B).
 * Maps emails and names used in Co-Authored-By trailers or authorship to an agentId.
 */
export const AgentSignatureSchema = z.object({
  agentId: z.string(),
  emails: z.array(z.string()),
  names: z.array(z.string()),
});
export type AgentSignature = z.infer<typeof AgentSignatureSchema>;

export const AgentDefinitionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  /** Typed into a login shell, not passed to `pty.spawn`. */
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  /**
   * CLI arguments passed to resume a previous conversation on revive.
   *
   * Roster data beside `args`; absent means no Resume button is offered.
   * Merging via `agents.json` replaces a builtin whole, so an override
   * that wants `resume` must restate `id`, `label`, `command`, `accent`, etc.
   */
  resume: z.array(z.string()).optional(),
  /** CSS colour for the agent's icon. */
  accent: z.string().min(1),
  /**
   * Key into the renderer's `AGENT_ICONS` registry. Absent means the agent's
   * own `id`, which keeps the builtins from repeating themselves; an
   * unrecognised key costs the user their glyph, not their row.
   */
  icon: z.string().min(1).optional(),
  /**
   * One-line hint shown as the `+` menu's `disabledReason` when the install
   * probe cannot find `command` — e.g. `npm i -g @gitlawb/openclaude`. A
   * session that would open and immediately print `command not found` becomes
   * an explanation instead.
   */
  install: z.string().min(1).optional(),
  /** Command to update the CLI installation. */
  update: z.string().min(1).optional(),
  /** Command to uninstall the CLI. */
  uninstall: z.string().min(1).optional(),
  /** Documentation URL for the agent. */
  docsUrl: z.string().min(1).optional(),
  /** The primary environment variable name for the provider's API key. */
  apiKeyEnvVar: z.string().min(1).optional(),
  /**
   * Git commit signatures (emails and display names) this agent uses in
   * Co-Authored-By trailers or authorship (Phase 78 Theme B).
   */
  signatures: AgentSignatureSchema.optional(),
  /**
   * Two markers this agent's own TUI prints, used to guess whether it is
   * thinking or waiting on you — see main's `activity-detect.ts`. Roster data
   * beside `resume` and `install`, for the same reason: a second agent CLI
   * needs an `agents.json` entry, not a release.
   *
   * Absent means no detector. A missing marker set is never guessed at — an
   * agent with no `activity` draws the honest "unknown" mark rather than a
   * borrowed pattern that would silently misreport.
   */
  activity: z
    .object({
      /** Matches while the agent is generating — a spinner glyph, a token counter. */
      thinking: RegexSource,
      /** Matches the agent's frame-ending footer — the mode line, a shortcut hint. */
      frameEnd: RegexSource,
      /**
       * Matches only while the agent is asking the user something — an option
       * sheet's selection caret, a confirm hint. Optional because it is a
       * refinement: an agent without one still gets thinking/idle, it just
       * never reports `waiting` — a frame that is neither generating nor
       * asking reads as idle, the honest default.
       */
      awaitingInput: RegexSource.optional(),
    })
    .optional(),
  /**
   * Which alternate backends this agent can be pointed at, beyond its own
   * native CLI/API — today only `'ollama'` exists (Phase 96 Theme H). Absent
   * or empty means the agent only ever runs natively; Settings ▸ Agent shows
   * a backend/model picker only for an agent that lists one here. The recipe
   * for each backend lives in `ollama-launch.ts`, not on this schema — this
   * field is just "is it offered", not "how".
   */
  backends: z.array(z.enum(['ollama'])).optional(),
});
export type AgentDefinition = z.infer<typeof AgentDefinitionSchema>;

/**
 * Whether an agent's command exists on *this* machine, resolved by main.
 *
 * Kept apart from {@link AgentDefinitionSchema} on purpose: the definition is
 * config a user hand-edits, this is a probe result with a lifetime measured in
 * seconds. Folding them into one object would mean `mergeAgents` validating a
 * runtime fact, and `agents.json` gaining two fields nobody should write.
 *
 * `installed: false` is only ever asserted by a probe that *ran and answered*.
 * A probe that could not answer at all omits the agent entirely, and the
 * renderer treats an absent status as "assume it works" — a probe that failed
 * must not disable an agent that is sitting right there on the PATH.
 */
export const AgentStatusSchema = z.object({
  id: z.string().min(1),
  installed: z.boolean(),
  /** Absolute path the command resolved to, when it resolved at all. */
  resolvedPath: z.string().min(1).nullable(),
  /** Version string parsed from CLI probe output, when available. */
  version: z.string().min(1).nullable().optional(),
});
export type AgentStatus = z.infer<typeof AgentStatusSchema>;

/**
 * Where the install probe stands — the fact `status` alone cannot carry.
 *
 * - `checking` — no answer yet (startup, or a forced re-probe with nothing
 *   cached). Never rendered as "installed" and never as "missing".
 * - `ready` — a probe answered; `status` holds its per-agent results.
 * - `unknown` — the probe errored or timed out with nothing usable. Fail-soft:
 *   unknown is NOT "not installed", so no row is greyed, but the UI says so.
 */
export const AgentProbeStateSchema = z.enum(['checking', 'ready', 'unknown']);
export type AgentProbeState = z.infer<typeof AgentProbeStateSchema>;

/**
 * The agents that ship with the app.
 *
 * Overridable per-user by `agents.json` in the Electron userData directory,
 * merged by `id` — so adding one is an edit, not a release.
 */
export const BUILTIN_AGENTS: readonly AgentDefinition[] = [
  {
    id: 'claude',
    label: 'Claude',
    command: 'claude',
    args: [],
    resume: ['--continue'],
    backends: ['ollama'],
    accent: '#D97757',
    install: 'curl -fsSL https://claude.ai/install.sh | bash',
    update: 'npm i -g @anthropic-ai/claude-code',
    uninstall: 'npm rm -g @anthropic-ai/claude-code',
    docsUrl: 'https://docs.anthropic.com/en/docs/agents-and-tools/claude-code',
    apiKeyEnvVar: 'ANTHROPIC_API_KEY',
    signatures: {
      agentId: 'claude',
      emails: ['noreply@anthropic.com'],
      names: ['Claude', 'Claude Code'],
    },
    /*
      Two independent tells, because Claude Code's spinner row grows and
      shrinks with the width it is given and with how long the turn has run:
      the spinner glyph (`✢✳✶✻✽`) followed by a verb ending in an ellipsis, the
      `↓ 4.5k tokens` counter, or "esc to interrupt" — any one is enough. The
      frame-end marker is the mode footer printed on EVERY repaint, generating
      or not, so it is read as a boundary first and "waiting" only when no
      spinner tell appears before it in the same frame — see
      `activity-detect.ts` for why keying on "esc to interrupt" alone left
      thinking undetected from Claude Code 2.1.x onward.
    */
    activity: {
      thinking:
        '[\\u2722\\u2733\\u2736\\u273B\\u273D][^\\n]{0,200}\\u2026|\\u2193[^\\n]{0,40}tokens|esc to interrupt',
      frameEnd: 'shift\\+tab to cycle|auto mode on|\\? for shortcuts',
      /*
        The option-sheet selection caret: `❯ 1. Yes` — a `❯` followed by a
        numbered choice. Every sheet Claude Code blocks on (AskUserQuestion,
        permission prompts, plan approval) draws at least one such row; the
        input box's own caret never carries the number, and transcript prose
        practically never reproduces the TUI-drawn `❯`. "enter to confirm" is
        the sheets' footer hint, a second independent tell for the same state.
      */
      awaitingInput: '\\u276F\\s{1,3}\\d{1,2}[.)]\\s|enter to confirm',
    },
  },
  {
    /*
      `cursor` used to type the desktop editor's own launcher into the pty —
      it opened a GUI window, not a terminal agent. `cursor-agent` is the
      Cursor CLI terminal binary (the install script also symlinks `agent`,
      which collides with other CLIs like Grok's agent, so we use `cursor-agent`).
    */
    id: 'cursor',
    label: 'Cursor',
    command: 'cursor-agent',
    args: [],
    resume: ['--continue'],
    accent: '#0066FF',
    icon: 'SiCursor',
    install: 'curl https://cursor.com/install -fsS | bash',
    update: 'curl https://cursor.com/install -fsS | bash',
    uninstall: 'rm -f ~/.local/bin/cursor-agent ~/.local/bin/agent',
    docsUrl: 'https://docs.cursor.com',
    apiKeyEnvVar: 'CURSOR_API_KEY',
    signatures: {
      agentId: 'cursor',
      emails: ['cursor@cursor.com', 'agent@cursor.com'],
      names: ['Cursor'],
    },
  },
  {
    /*
      `agy`, not `antigravity-ide`: the latter is a shim that opens the IDE,
      which is not a thing a terminal session can host. The id follows the
      command so a user reading `terminals.json` can tell what ran; the mark is
      named separately because "agy" is not what the brand is called.
    */
    id: 'agy',
    label: 'Antigravity',
    command: 'agy',
    args: [],
    resume: ['--continue'],
    accent: '#4285F4',
    icon: 'antigravity',
    install: 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
    update: 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
    uninstall: 'rm -f ~/.local/bin/agy',
    docsUrl: 'https://antigravity.google/docs',
    apiKeyEnvVar: 'GEMINI_API_KEY',
    signatures: {
      agentId: 'agy',
      emails: ['antigravity@google.com'],
      names: ['Antigravity', 'agy'],
    },
    /*
      Phase 50 Theme F, captured from a real session (a PTY-driven trivial
      prompt, ANSI stripped). Two independent tells for the same reason
      Claude's own entry gives: the braille spinner (`⣷⣯⣟⡿⢿⣻⣽⣾`, a Braille
      Patterns block glyph — U+2800-28FF — immediately before "Generating")
      and "esc to cancel", which is printed on every repaint of a turn in
      progress. The frame-end footer, printed only once idle, happens to be
      the identical string Claude Code uses for its own — different app,
      same UX copy, unrelated coincidence.

      No `awaitingInput` here: the one option-sheet this session actually
      triggered (a first-run "Do you trust this folder?" prompt) draws its
      selected row as a bare `> ` — the SAME leading glyph the ordinary idle
      input box always shows empty. A regex keyed on it would fire on every
      idle frame, which is worse than no marker, so this is left unset
      rather than guessed.
    */
    activity: {
      thinking: '[\\u2800-\\u28ff][^\\n]{0,40}Generating|esc to cancel',
      frameEnd: '\\? for shortcuts',
    },
  },
  {
    id: 'codex',
    label: 'Codex',
    command: 'codex',
    args: [],
    resume: ['resume', '--last'],
    backends: ['ollama'],
    accent: '#10A37F',
    install: 'npm i -g @openai/codex',
    update: 'npm i -g @openai/codex',
    uninstall: 'npm rm -g @openai/codex',
    docsUrl: 'https://github.com/openai/codex',
    apiKeyEnvVar: 'OPENAI_API_KEY',
    signatures: {
      agentId: 'codex',
      emails: ['noreply@github.com', 'codex@openai.com', 'noreply@openai.com'],
      names: ['Codex'],
    },
    // No `activity` set — Phase 50 Theme F could not capture a real Codex
    // session in this pass: the local CLI required `codex login` (an
    // interactive OAuth device flow), which is not something to drive
    // unattended just to author a regex. Left unset rather than guessed —
    // the phase doc's own bar for excluding a marker set.
  },
  {
    id: 'copilot',
    label: 'Copilot',
    command: 'copilot',
    args: [],
    resume: ['--continue'],
    backends: ['ollama'],
    accent: '#6E40C9',
    icon: 'SiGithubcopilot',
    install: 'curl -fsSL https://gh.io/copilot-install | bash',
    update: 'curl -fsSL https://gh.io/copilot-install | bash',
    uninstall: 'rm -f ~/.local/bin/copilot',
    docsUrl: 'https://docs.github.com/en/copilot',
    apiKeyEnvVar: 'GITHUB_TOKEN',
    signatures: {
      agentId: 'copilot',
      emails: ['copilot@github.com', 'github-copilot[bot]@users.noreply.github.com'],
      names: ['GitHub Copilot', 'Copilot'],
    },
  },
  {
    id: 'openclaude',
    label: 'OpenClaude',
    command: 'openclaude',
    args: [],
    accent: '#8B5CF6',
    install: 'npm i -g @gitlawb/openclaude',
    update: 'npm i -g @gitlawb/openclaude',
    uninstall: 'npm rm -g @gitlawb/openclaude',
    docsUrl: 'https://github.com/gitlawb/openclaude',
    apiKeyEnvVar: 'ANTHROPIC_API_KEY',
    signatures: {
      agentId: 'openclaude',
      emails: ['openclaude@users.noreply.github.com'],
      names: ['OpenClaude'],
    },
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    command: 'opencode',
    args: [],
    resume: ['--continue'],
    backends: ['ollama'],
    accent: '#03B000',
    install: 'npm i -g opencode-ai',
    update: 'npm i -g opencode-ai',
    uninstall: 'npm rm -g opencode-ai',
    docsUrl: 'https://github.com/opencode-ai/opencode',
    apiKeyEnvVar: 'OPENAI_API_KEY',
    signatures: {
      agentId: 'opencode',
      emails: ['opencode@users.noreply.github.com'],
      names: ['OpenCode'],
    },
    /*
      Phase 50 Theme F, captured the same way as `agy`'s. OpenCode's own
      braille spinner (`⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏`, the classic "dots" cli-spinner set —
      also Braille Patterns, U+2800-28FF, coincidentally the same block agy's
      distinct glyph set falls in) sits beside the literal word "Thinking";
      "esc interrupt" is the same turn's second independent tell, printed on
      every repaint while it runs. `frameEnd` is "tab agents" — the label on
      the idle input box's own agent-switch hint, verified absent from every
      frame between "Thinking" appearing and the response text landing, so it
      is read as a real idle-only boundary rather than a persistent status
      string like the "Build · Big Pickle" model/agent line beside it (that
      one prints in both states and would tell the detector nothing).

      No `awaitingInput`: no session in this pass ever reached a tool-approval
      or option-sheet frame to read one from.
    */
    activity: {
      thinking: '[\\u2800-\\u28ff][^\\n]{0,20}Thinking|esc interrupt',
      frameEnd: 'tab agents',
    },
  },
  {
    id: 'kilo',
    label: 'Kilo Code',
    command: 'kilo',
    args: [],
    resume: ['--continue'],
    accent: '#FF5500',
    install: 'npm i -g @kilocode/cli',
    update: 'npm i -g @kilocode/cli',
    uninstall: 'npm rm -g @kilocode/cli',
    docsUrl: 'https://kilocode.com',
    apiKeyEnvVar: 'KILO_API_KEY',
    signatures: {
      agentId: 'kilo',
      emails: ['kilo@kilocode.com'],
      names: ['Kilo Code', 'Kilo'],
    },
  },
  {
    id: 'aider',
    label: 'Aider',
    command: 'aider',
    args: [],
    resume: ['--restore-chat-history'],
    accent: '#D93838',
    install: 'curl -LsSf https://aider.chat/install.sh | sh',
    update: 'pip install -U --upgrade aider-chat',
    uninstall: 'pip uninstall -y aider-chat',
    docsUrl: 'https://aider.chat/docs',
    apiKeyEnvVar: 'OPENAI_API_KEY',
    signatures: {
      agentId: 'aider',
      emails: ['aider@aider.chat'],
      names: ['Aider'],
    },
  },
  {
    id: 'cline',
    label: 'Cline',
    command: 'cline',
    args: [],
    resume: ['--continue'],
    backends: ['ollama'],
    accent: '#5F52FF',
    icon: 'SiCline',
    install: 'npm i -g cline',
    update: 'npm i -g cline',
    uninstall: 'npm rm -g cline',
    docsUrl: 'https://github.com/cline/cline',
    apiKeyEnvVar: 'ANTHROPIC_API_KEY',
    signatures: {
      agentId: 'cline',
      emails: ['cline@cline.bot'],
      names: ['Cline'],
    },
  },
  {
    /*
      "Grok Build", xAI's own coding agent — x.ai/build, verified against
      docs.x.ai/build/overview and docs.x.ai/build/cli/reference. `grok` with
      no arguments opens an interactive session in the cwd; `-c`/`--continue`
      resumes the most recent one for that directory, the same shape Claude
      and Cursor already use `resume` for here. Renders the local `GrokIcon`
      SVG mark (circle with two eye cutouts) in the renderer.
    */
    id: 'grok',
    label: 'Grok',
    command: 'grok',
    args: [],
    resume: ['--continue'],
    accent: '#000000',
    install: 'curl -fsSL https://x.ai/cli/install.sh | bash',
    update: 'curl -fsSL https://x.ai/cli/install.sh | bash',
    uninstall: 'npm rm -g grok-cli',
    docsUrl: 'https://docs.x.ai/docs/overview',
    apiKeyEnvVar: 'XAI_API_KEY',
    signatures: {
      agentId: 'grok',
      emails: ['grok@x.ai'],
      names: ['Grok', 'Grok Build'],
    },
  },
  {
    /*
      Block's open-source agent. `github.com/block/goose` now redirects to
      `github.com/aaif-goose/goose`: Block donated the project to the Linux
      Foundation's Agentic AI Foundation in December 2025, and goose-docs.ai
      is the successor docs site — verified by fetching the referenced
      goose-docs.ai/docs/getting-started/installation/ page directly, and
      cross-checked against the block/goose repo redirect. Unlike every other
      row here, bare `goose` does NOT start a session (confirmed against
      goose-docs.ai/docs/guides/goose-cli-commands/: it prints `--help`) —
      `goose session` does, so the subcommand lives in `args`; `--resume`
      replaces `args` to continue the most recent session for the cwd. No
      `icon`: no Goose/Block mark in react-icons' `si` set.
    */
    id: 'goose',
    label: 'Goose',
    command: 'goose',
    args: ['session'],
    resume: ['session', '--resume'],
    accent: '#2E7D32',
    install:
      'curl -fsSL https://github.com/aaif-goose/goose/releases/download/stable/download_cli.sh | bash',
    update:
      'curl -fsSL https://github.com/aaif-goose/goose/releases/download/stable/download_cli.sh | bash',
    uninstall: 'rm -f ~/.local/bin/goose',
    docsUrl: 'https://goose-docs.ai',
    apiKeyEnvVar: 'OPENAI_API_KEY',
    signatures: {
      agentId: 'goose',
      emails: ['goose@block.xyz', 'goose@aaif-goose.org'],
      names: ['Goose'],
    },
  },
] as const;

/**
 * Build the CLI arguments needed to resume an agent conversation (Phase 86 Theme C,
 * extended for `agy` in Phase 146 Theme B).
 *
 * For agents where exact-conversation resume is supported ('claude', 'codex', and 'agy')
 * and an agent-native conversation ID is provided, returns the exact resume argv:
 * - 'claude': ['--resume', conversationId]
 * - 'codex': ['resume', conversationId]
 * - 'agy': ['--conversation', conversationId]
 *
 * Otherwise, falls back to the agent's defined `resume` args (e.g. ['--continue']
 * or ['resume', '--last']) if present and non-empty.
 *
 * Returns `null` if the agent has no resume mechanism configured (such as 'cline').
 */
export function buildResumeCommand(
  agent: Pick<AgentDefinition, 'id' | 'resume'>,
  conversationId?: string | null,
): string[] | null {
  const trimmedId = conversationId?.trim();
  if (trimmedId) {
    if (agent.id === 'claude') {
      return ['--resume', trimmedId];
    }
    if (agent.id === 'codex') {
      return ['resume', trimmedId];
    }
    if (agent.id === 'agy') {
      return ['--conversation', trimmedId];
    }
  }

  if (agent.resume && agent.resume.length > 0) {
    return [...agent.resume];
  }

  return null;
}

const SAFE_POSIX_ARG_RE = /^[A-Za-z0-9._:/@-]+$/;

/**
 * Quote a single POSIX shell argument using single quotes when it contains
 * whitespace, shell metacharacters, or is empty.
 */
export function quotePosixArg(value: string): string {
  if (SAFE_POSIX_ARG_RE.test(value)) {
    return value;
  }
  return `'${value.replace(/'/g, "'\\''")}'`;
}

/**
 * Format a copy-pasteable POSIX shell command to `cd` into `cwd` and resume
 * the given agent conversation when a resume command is available.
 */
export function formatShellResumeCommand(
  cwd: string,
  agent?: Pick<AgentDefinition, 'id' | 'command' | 'resume'> | null,
  conversationId?: string | null,
): string {
  const cdPart = `cd ${quotePosixArg(cwd)}`;
  if (!agent) {
    return cdPart;
  }
  const resumeArgs = buildResumeCommand(agent, conversationId);
  if (!resumeArgs || resumeArgs.length === 0) {
    return cdPart;
  }
  return `${cdPart} && ${quotePosixArg(agent.command)} ${resumeArgs.map(quotePosixArg).join(' ')}`;
}

/**
 * The persisted half of a terminal, as written to `terminals.json`.
 *
 * Note what is *absent*: no `ptyId`, and no liveness flag. Both belong to a
 * running app, and persisting either would let a stale file claim a process that
 * died with the last quit.
 */
export const TerminalSessionSchema = z
  .object({
    id: z.string().min(1),
    kind: TerminalSessionKindSchema,
    /** Set when `kind === 'agent'`; the roster entry that started it. */
    agentId: z.string().min(1).optional(),
    /**
     * The custom agent (Phase 154) this session was launched from, when it was.
     * Declared inline: this schema cannot be `.extend()`ed, and without it
     * `TerminalSaveRequest`'s parse would strip the field.
     */
    profileId: z.string().min(1).optional(),
    /** Display label — the repo name, by default. */
    title: z.string(),
    /**
     * The session's own name, shown after the repo name in the terminal list.
     *
     * User-set only — an auto-detected title (from the shell's OSC title, or a
     * shell session's last command) lives in the renderer's runtime state, not
     * here, so a live guess is never written to disk as if the user had chosen
     * it themselves.
     */
    name: z.string().min(1).optional(),
    cwd: z.string().min(1),
    /** The repo this session was opened against, for grouping and labelling. */
    repoId: z.string().min(1),
    createdAt: z.number().int().nonnegative(),
    /**
     * Whether this session was deliberately put to sleep (process killed,
     * transcript kept). Persisted in `terminals.json` so a slept row survives
     * a reload or relaunch as asleep, not ended.
     */
    asleep: z.boolean().optional(),
    /** Which surface renders this session. Absent means `main`. */
    surface: TerminalSurfaceSchema.optional(),
    /**
     * Binds a `'kanban'` session back to the ProjectV2 card that launched it
     * (Phase 41), so a board reopened after a restart can re-attach a still
     * running session to its card. Set only for `surface: 'kanban'` sessions;
     * absent for every other surface.
     *
     * Must be listed in the object literal, not added via `.extend()` —
     * `TerminalSessionSchema` closes with `.superRefine`, which returns a
     * `ZodEffects` that cannot be extended.
     */
    taskRef: z.object({ projectId: z.string().min(1), itemId: z.string().min(1) }).optional(),
    /**
     * Which loop dispatched this session (a `LoopDefinition.id`, e.g. `guard`
     * or a custom loop's id). Loop sessions list in the terminal panel under
     * their own "Loops" group, each row wearing that loop's icon and colour;
     * one loop can dispatch any number of them. Absent for every other session.
     */
    loopId: z.string().min(1).optional(),
    /**
     * The `LoopModel` and `LoopEffort` ids a loop session was launched with,
     * stamped so its row can read "Claude (Opus 5.5 · low) > repo". Plain
     * strings rather than the loops enums: a later rename must not make an
     * old persisted session fail to parse.
     */
    loopModel: z.string().min(1).optional(),
    loopEffort: z.string().min(1).optional(),
    /**
     * Agent-native conversation id (UUID) captured from disk, e.g. Claude Code or
     * Codex conversation id, enabling exact-conversation resume (Phase 86).
     *
     * Must be listed in the object literal before `.superRefine()` —
     * `TerminalSessionSchema` cannot be `.extend()`ed.
     */
    agentConversationId: z.string().optional(),
    /**
     * Which ProjectV2 board this session is working against (Phase 95 Theme
     * H) — stamped at launch by card Play, drag-to-skill and Auto-mate.
     * Broader than {@link taskRef}: a card-launched session carries both
     * (mirroring the same `projectId`), but a future workflow-run launch
     * (Theme J's agent/script node executors) can be scoped to a project with
     * no single card behind it, which `taskRef`'s `kanban`-surface-only shape
     * cannot express. `forge` is the account's `ForgeAccount.kind` at launch
     * time — carried for disambiguation should two providers ever mint the
     * same project id, not required by today's scope filtering, which keys
     * on `projectId` alone.
     *
     * Must be listed in the object literal, not added via `.extend()` — see
     * this schema's own closing `.superRefine()` note.
     */
    projectRef: z.object({ projectId: z.string().min(1), forge: z.string().min(1) }).optional(),
    /**
     * Which workflow run (and node) launched this session (Phase 95 Theme H)
     * — unset until Theme J's agent/script node executors exist to stamp it
     * (today's workflow engine runs in-process, no pty). The field ships now
     * so that landing does not need a schema change.
     */
    workflowRunRef: z
      .object({ workflowId: z.string().min(1), runId: z.string().min(1), nodeId: z.string().min(1) })
      .optional(),
    /**
     * The forge account active in the app (`forgeActiveAccountId`) when this
     * session launched — `ForgeAccount.id`'s own `${kind}:${host}:${login}`
     * shape, best-effort: the app has no per-repo/per-board account binding
     * today, only one globally "active" account, so this is what "the forge
     * user that started it" means until that changes.
     */
    forgeAccountKey: z.string().min(1).optional(),
    /**
     * Session identity for an Ollama-backed launch (Phase 96 Theme H),
     * stamped once at `openSession()` time from the binding resolved then —
     * a running session keeps what it launched with even if the binding is
     * changed afterward in Settings. Absent means native, the same
     * "omitted field = default" convention every other optional field on
     * this schema follows. `ollamaModel` is only ever set alongside
     * `backend: 'ollama'`.
     *
     * Must be listed in the object literal, not added via `.extend()` — see
     * this schema's own closing `.superRefine()` note.
     */
    backend: z.enum(['native', 'ollama']).optional(),
    ollamaModel: z.string().min(1).optional(),
    /**
     * The session's shell runs under a Seatbelt profile (Phase 121 Theme E), stamped from the pty's
     * create reply. Absent means unconfined. Persisted so the lock survives a reload and shows on a
     * closed row; main, not this field, enforces it.
     */
    confined: z.boolean().optional(),
    /**
     * The suite app whose window opened this session (Phase 123 Theme E). Absent means
     * `'studio'` — every record written before the field existed — so nothing on disk
     * migrates; read it through {@link sessionAppId}.
     */
    appId: SuiteAppIdSchema.optional(),
    /** Chat id linked to this terminal session for unified session view switching (Phase 146). */
    linkedChatId: z.string().min(1).optional(),
    /** Preferred view mode when opening this unified session (Phase 146). */
    preferredView: UnifiedSessionViewModeSchema.optional(),
  })
  .superRefine(agentIdMatchesKind);
export type TerminalSession = z.infer<typeof TerminalSessionSchema>;

/** The app a session belongs to, with the absent-means-studio default applied. */
export function sessionAppId(session: Pick<TerminalSession, 'appId'>): SuiteAppId {
  return session.appId ?? 'studio';
}

/**
 * `kind` and `agentId` are one fact, so neither half may travel alone.
 *
 * `agentId` was declared optional with a comment saying it is set when the kind
 * is `agent` — a rule the schema did not actually hold anyone to. Both halves
 * degrade silently rather than loudly, which is why this is worth a refinement
 * rather than a convention:
 *
 * - An **agent without an id** restores as a row the roster cannot resolve, so
 *   it loses its accent and its Claude mark and reads as a plain shell — and
 *   `agentInput` returns `undefined`, so reviving it starts a bare login shell
 *   instead of the agent. It is still labelled an agent throughout.
 * - A **shell carrying an id** is the inverse: the session list looks the id up
 *   and paints the mark on a terminal that is not running an agent.
 *
 * Both are reachable from `terminals.json`, which is a file on disk that
 * outlives any one build.
 */
export function agentIdMatchesKind(
  session: { kind: TerminalSessionKind; agentId?: string },
  ctx: z.RefinementCtx,
): void {
  if (session.kind === 'agent' && session.agentId === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['agentId'],
      message: 'an agent session must name the agent that started it',
    });
  }
  if (session.kind === 'shell' && session.agentId !== undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['agentId'],
      message: 'a shell session has no agent to name',
    });
  }
}

/**
 * How much output is kept per session, in bytes.
 *
 * Sized to hold 1 MB — enough that a restored agent session still shows the
 * conversation that produced the state you left it in, and the buffer now lives
 * in the detached broker process.
 */
export const SCROLLBACK_BYTES = 1024 * 1024;
