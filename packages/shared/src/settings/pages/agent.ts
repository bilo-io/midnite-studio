import { defineSetting, settingEnum, type PageOnlySetting, type SettingSpec } from '../setting-spec';

/** Settings ▸ Agent. */
export const AGENT_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'primaryAgent',
    label: 'Primary agent',
    aliases: ['primary agent', 'default agent'],
    help: 'Which agent the midnite menu opens a fresh session with.',
    page: 'agent',
    section: 'midnite-menu',
    // An agent id from the roster (built-ins plus agents.json) — an open set, so text rather than an enum.
    value: { kind: 'text', max: 100 },
    default: 'claude',
    example: 'make codex the primary agent',
  }),
  defineSetting({
    key: 'skillExecutionMode',
    label: 'Execution mode',
    aliases: ['skill execution mode', 'headless skills'],
    help: 'Whether triggering a skill opens an interactive session or executes headless in print mode.',
    page: 'agent',
    section: 'midnite-menu',
    value: settingEnum({ interactive: 'Interactive', headless: 'Headless' }),
    default: 'interactive',
    tier: 'confirm',
    example: 'run skills headless',
  }),
  defineSetting({
    key: 'headlessAiOllamaModel',
    label: 'Headless AI features use',
    aliases: ['headless ai model', 'headless model'],
    help: 'The Ollama model the headless AI features use instead of the primary agent; blank means the primary agent.',
    page: 'agent',
    section: 'midnite-menu',
    value: { kind: 'text', max: 200, nullable: true },
    default: null,
    example: null,
  }),
  defineSetting({
    key: 'confineNewSessions',
    label: 'Confine new sessions',
    aliases: ['confinement', 'sandbox new sessions'],
    help: 'Runs each new agent terminal and council member under a macOS sandbox: it can write only to its repo, its worktrees and scratch space, and cannot read ~/.ssh, ~/.aws, ~/.gnupg, the keychain, the suite\'s vault files or any other repo you have open. Sessions already running are not changed. Network access is unchanged.',
    page: 'agent',
    value: { kind: 'bool' },
    default: false,
    // Lifting the sandbox needs a yes; turning it on does not.
    tier: 'confirm',
    directValues: [true],
    example: 'confine new sessions',
  }),
];

export const AGENT_PAGE_ONLY: readonly PageOnlySetting[] = [
  {
    key: 'agentSkills',
    page: 'agent',
    section: 'midnite-menu',
    tier: 'direct',
    reason: 'One free-text skill field per midnite menu entry — a command string, not something to dictate.',
  },
  {
    key: 'agentModes',
    page: 'agent',
    section: 'agents',
    tier: 'direct',
    reason: 'A per-agent map keyed by roster id, an open set.',
  },
  {
    key: 'agentBackends',
    page: 'agent',
    section: 'agents',
    tier: 'confirm',
    reason: "Each agent's leaf is a binding ({ backend, model }), not one sayable value; Theme D can add per-agent paths.",
  },
  {
    key: 'loopModifierDefaults',
    page: 'agent',
    section: 'loops',
    tier: 'direct',
    reason: 'Per-loop modifier sets, keyed by loop id (built-in and custom).',
  },
  {
    key: 'customLoops',
    page: 'agent',
    section: 'loops',
    tier: 'direct',
    reason: "The user's own loop definitions, authored in the FAB panel's Edit mode.",
  },
];
