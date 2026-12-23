import { Fragment, useEffect, useMemo, useRef, useState } from 'react';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LuBot,
  LuExternalLink,
  LuFlaskConical,
  LuFolder,
  LuFolderTree,
  LuGitCommitVertical,
  LuLock,
  LuRefreshCw,
  LuRepeat,
  LuTerminal,
  LuTrash2,
} from 'react-icons/lu';

import { SettingsAccordion } from '../settings-section';

import {
  CLAUDE_COMMANDS,
  DEFAULT_AGENT_MODE,
  DEFAULT_LOOPS,
  LOOP_GROUPS,
  agentFitness,
  isCustomLoop,
  effectiveContextLength,
  type AgentDefinition,
  type AgentMode,
  type AgentProbeState,
  FEATURE_FLAG_IDS,
  FEATURE_FLAGS,
  type AgentStatus,
  type ClaudeInfo,
  type LoopDefinition,
  type SkillExecutionMode,
  EMPTY_OLLAMA_SETTINGS,
} from '@midnite/studio-shared';

import { useFeatureFlagsStore } from '@midnite/studio-frame';

import { IconButton } from '../../../components/icon-button';
import { SettingsSwitchRow } from '../../../components/form/settings-switch-row';
import { resolveAgentIcon } from '../../../components/icons';
import { MidniteIcon } from '../../../components/icons/midnite-icon';
import { bridge, hasBridge } from '../../../services/bridge';
import { openInMidnite } from '../../../services/open-in-midnite';
import { useHookStatus, useKnownSkills, useRepos, useSetHookInstalled } from '../../../services/queries';
import { DEFAULT_AGENT_SKILLS, useUiStore } from '../../../store/ui-store';
import { AGENT_COMMANDS } from '../../agent/agent-commands';
import { loopSpectrumProps } from '../../loops/loop-spectrum';
import { loopLabel } from '../../loops/use-all-loops';
import { loopIcon } from '../../loops/loop-icons';
import { recheckAgents } from '../../agent/agent-probe-store';
import { useAgents } from '../../terminal/use-agents';
import { submitCommand } from '../../terminal/submit-command';
import { useTerminalStore } from '../../terminal/terminal-store';
import { FileTree } from '../../files/file-tree';
import { FilePreview } from '../../files/preview/file-preview';
import { Choice, Field } from './controls';
import { SkillRunTally, unresolvedSlashCommands, useSkillRunSummaries } from './skill-run-tally';
import { AgentKeyField } from '@midnite/studio-feature-vault/renderer';

/**
 * The Agent page: what `~/.claude` holds, which Claude CLI is installed, where
 * the sidebar's midnite menu points, and the two maintenance actions with
 * deliberately different postures —
 *
 * - **Update Claude** runs in main and streams its output here (low blast radius).
 * - **Uninstall** is only ever PASTED into the integrated terminal, without a
 *   newline. Pressing Enter is the confirmation — the app never removes an
 *   installation itself.
 */
/**
 * "Confine new sessions" (Phase 121 Theme E): new terminal and council sessions run under a macOS Seatbelt
 * profile — writes stay in the repo and scratch space, SSH keys, cloud credentials and other repos cannot be
 * read. Off by default this phase. Where `sandbox-exec` is missing the switch is locked and says why.
 */
function ConfinementAccordion() {
  const confine = useUiStore((s) => s.confineNewSessions);
  const setConfine = useUiStore((s) => s.setConfineNewSessions);
  const { data: status } = useQuery({
    queryKey: ['confinement-status'],
    queryFn: async () => bridge()!.confinement.status(),
    enabled: hasBridge(),
  });
  const unavailable = status !== undefined && !status.available;
  return (
    <SettingsAccordion title="Confinement" icon={<LuLock className="h-4 w-4" />}>
      <div className="flex flex-col gap-3 p-3">
        <SettingsSwitchRow
          settingKey="confineNewSessions"
          id="confine-new-sessions"
          label="Confine new sessions"
          description="Runs each new agent terminal and council member under a macOS sandbox: it can write only to its repo, its worktrees and scratch space, and cannot read ~/.ssh, ~/.aws, ~/.gnupg, the keychain, the suite's vault files or any other repo you have open. Sessions already running are not changed. Network access is unchanged."
          on={confine && !unavailable}
          onToggle={(_id, next) => setConfine(next)}
          disabled={unavailable}
          {...(unavailable ? { title: status?.reason ?? 'Confinement is not available on this machine.' } : {})}
        />
        {unavailable ? (
          <p data-testid="confinement-unavailable" className="text-[11px] leading-relaxed text-muted-foreground">
            Confinement is unavailable: {status?.reason ?? 'sandbox-exec could not be used on this machine.'} Sessions run as before.
          </p>
        ) : null}
      </div>
    </SettingsAccordion>
  );
}

/**
 * Feature flags (Phase 134 Theme D): local switches for surfaces not on for
 * everyone, collapsed by default — a testing aid, not an entitlement. The
 * flags and their defaults are `shared/src/feature-flags.ts`.
 */
function FeatureFlagsAccordion() {
  const flags = useFeatureFlagsStore((s) => s.flags);
  const setFlag = useFeatureFlagsStore((s) => s.setFlag);
  return (
    <SettingsAccordion title="Feature flags (testing)" icon={<LuFlaskConical className="h-4 w-4" />}>
      <div className="flex flex-col gap-3 p-3">
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Local switches for testing features that are not on for everyone. They change this machine only and check no
          account or licence.
        </p>
        {FEATURE_FLAG_IDS.map((id) => (
          <SettingsSwitchRow
            key={id}
            id={`feature-flag-${id}`}
            label={FEATURE_FLAGS[id].label}
            description={FEATURE_FLAGS[id].description}
            on={flags[id]}
            onToggle={(_id, next) => setFlag(id, next)}
          />
        ))}
      </div>
    </SettingsAccordion>
  );
}

/** Phase 115 Theme D: no usable Keychain means vault entries (agent API keys included) last until quit. */
function KeychainNote() {
  const { data } = useQuery({
    queryKey: ['vault-keychain-status'],
    queryFn: async () => (await bridge()?.vaultLock?.status({})) ?? null,
    enabled: hasBridge(),
  });
  if (!data || data.keychainAvailable) return null;
  return (
    <p data-testid="keychain-unavailable" className="text-[11px] leading-relaxed text-amber-500">
      Keychain unavailable: API keys you enter last until you quit.
    </p>
  );
}

export function AgentPage() {
  const queryClient = useQueryClient();
  const { data: info } = useQuery({
    queryKey: ['claude-info'],
    queryFn: async () => bridge()!.agent.claudeInfo(),
    enabled: hasBridge(),
  });

  return (
    <div className="flex flex-col gap-3">
      <SettingsAccordion title="Agents" icon={<LuBot className="h-4 w-4" />} defaultOpen>
        <div className="flex flex-col gap-3 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Install and manage coding agents on your machine. Configure CLI access, API keys, and update commands.
            </p>
            <IconButton
              icon={LuRefreshCw}
              label="Re-probe agents"
              size="sm"
              onClick={() => {
                // Forces main to re-probe (bypassing its TTL); the answer lands in the
                // shared store, so every picker updates, not just this page.
                void recheckAgents();
                void queryClient.invalidateQueries({ queryKey: ['agents'] });
                void queryClient.invalidateQueries({ queryKey: ['claude-info'] });
              }}
            />
          </div>
          <KeychainNote />
          <AgentsRoster />
        </div>
      </SettingsAccordion>

 <ConfinementAccordion />

      <SettingsAccordion title="Session stamping" icon={<LuGitCommitVertical className="h-4 w-4" />}>
        <div className="flex flex-col gap-3 p-3">
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Installs a <code>prepare-commit-msg</code> hook into a repository&rsquo;s hooks
            directory that adds a <code>Midnite-Session:</code> trailer when a commit is made
            from an agent session started here. Off by default, and per repository — turning it
            on for one never touches another, and turning it off removes only the hook this
            switch installed.
          </p>
          <SessionStampingRepos />
        </div>
      </SettingsAccordion>

      <SettingsAccordion title="Claude" icon={<LuBot className="h-4 w-4" />} defaultOpen>
        <div className="flex flex-col gap-2 p-3">
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Detected through your login shell, the same way the terminal resolves it.
          </p>
          <ClaudeCard
            info={info}
            onRefresh={() => void queryClient.invalidateQueries({ queryKey: ['claude-info'] })}
          />
        </div>
      </SettingsAccordion>

      <SettingsAccordion title="midnite menu" icon={<MidniteIcon className="h-4 w-4" />} defaultOpen>
        <div className="flex flex-col gap-4 p-3">
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            What each entry of the sidebar&rsquo;s midnite menu types at a fresh session with the
            agent below. Point a skill field somewhere else and the menu follows — a skill is a
            file in your <code>~/.claude</code> (or its <code>.agents</code>/<code>.codex</code>{' '}
            siblings), not something this app ships, so it can be renamed or forked without the
            menu knowing. Anything the agent accepts works: a slash command, a slash command with
            arguments, or a plain sentence.
          </p>
          <PrimaryAgentPicker />
          <SkillExecutionModePicker />
          <HeadlessAiModelPicker />
          <SkillFields />
        </div>
      </SettingsAccordion>

      <SettingsAccordion title="Loops" icon={<LuRepeat className="h-4 w-4" />}>
        <div className="flex flex-col gap-4 p-3">
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            The six loops the quick-access panel runs. Each takes its base prompt from the{' '}
            <em>midnite menu</em> field above with the same name, so there is one place to
            change what a loop invokes. What you set here is which of a loop&rsquo;s prompt
            toggles a <em>fresh</em> run starts with — the boxes you tick in the panel itself
            apply to that run only, and are forgotten when the app closes.
          </p>
          <LoopDefaultFields />
        </div>
      </SettingsAccordion>

      <FeatureFlagsAccordion />

      <SettingsAccordion title="~/.claude" icon={<LuFolderTree className="h-4 w-4" />} defaultOpen>
        <div className="flex flex-col gap-2 p-3">
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Your agent's home folder — skills, projects, plans, settings. Read-only here.
          </p>
          <ClaudeHomeTree />
        </div>
      </SettingsAccordion>
    </div>
  );
}

function AgentCard({
  agent,
  status,
  probe,
  isPrimary,
  onSetPrimary,
  mode,
  onModeChange,
  highlighted,
}: {
  agent: AgentDefinition;
  status: AgentStatus | undefined;
  /** Where the shared install probe stands; only meaningful while `status` is absent. */
  probe: AgentProbeState;
  isPrimary: boolean;
  onSetPrimary: () => void;
  mode: AgentMode;
  onModeChange: (mode: AgentMode) => void;
  /** Briefly true right after a dropdown routed a click on this row here. */
  highlighted?: boolean;
}) {
  const Icon = resolveAgentIcon(agent);
  const isInstalled = status?.installed === true;
  const isChecking = !status && probe === 'checking';
  const isUnknown = !status && probe !== 'checking';

  const runCommand = isInstalled ? (agent.update ?? agent.install) : agent.install;
  const runLabel = isInstalled ? 'Update in Terminal' : 'Install in Terminal';

  return (
    <div
      data-testid={`agent-card-${agent.id}`}
      className={`flex flex-col gap-2.5 rounded-lg p-3 text-xs transition-all ${
        isPrimary ? 'primary-agent-card' : 'border border-border bg-card/40'
      } ${highlighted ? 'ring-2 ring-primary' : ''}`}
    >
      {/* Header row: Icon, Label, Status pill, Command chip, [Docs, Make primary] on far right */}
      <div className="flex flex-wrap items-center gap-2">
        <Icon aria-hidden className="h-4 w-4 shrink-0" style={{ color: agent.accent }} />
        <span className="font-medium text-foreground text-sm">{agent.label}</span>

        {isChecking ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
            Checking…
          </span>
        ) : isUnknown ? (
          <span
            title="The install check did not answer for this agent — it may still work."
            className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground"
          >
            Unknown
          </span>
        ) : isInstalled ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-500">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {status?.version ? `v${status.version}` : 'Installed'}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-500">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            Not installed
          </span>
        )}

        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
          {agent.command}
        </code>

        <div className="ml-auto flex items-center gap-2">
          {agent.docsUrl ? (
            <button
              type="button"
              onClick={() => openInMidnite(agent.docsUrl!)}
              title={`Open ${agent.label} documentation`}
              className="flex items-center gap-1 rounded border border-border px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <LuExternalLink className="h-3 w-3" />
              <span>Docs</span>
            </button>
          ) : null}

          {isPrimary ? (
            <span className="rounded-full bg-primary/10 border border-primary/30 px-2.5 py-0.5 text-[11px] font-medium text-primary">
              Primary
            </span>
          ) : (
            <button
              type="button"
              onClick={onSetPrimary}
              title="Set as primary agent for midnite menu"
              className="rounded border border-border px-2.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
            >
              Make primary
            </button>
          )}
        </div>
      </div>

      {status?.resolvedPath ? (
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => void bridge()?.agent.revealPath({ path: status.resolvedPath! })}
            title="Reveal in Finder"
            aria-label="Reveal in Finder"
            className="shrink-0 text-muted-foreground hover:text-foreground transition-colors p-0.5 rounded hover:bg-accent"
          >
            <LuFolder className="h-3.5 w-3.5" />
          </button>
          <span
            role="link"
            tabIndex={0}
            onClick={() => void bridge()?.agent.revealPath({ path: status.resolvedPath! })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                void bridge()?.agent.revealPath({ path: status.resolvedPath! });
              }
            }}
            title="Reveal in Finder"
            className="cursor-pointer truncate font-mono text-[10px] text-muted-foreground hover:text-foreground hover:underline transition-colors"
          >
            {status.resolvedPath}
          </span>
        </div>
      ) : null}

      {/* Mode toggle and API Key */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 border-t border-border/50">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-muted-foreground">Mode:</span>
          <div className="inline-flex rounded-md border border-border p-0.5 bg-muted/40 text-xs">
            {(['both', 'cli', 'api', 'none'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onModeChange(m)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  mode === m
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {m === 'both' ? 'Both' : m === 'cli' ? 'CLI' : m === 'api' ? 'API' : 'None'}
              </button>
            ))}
          </div>
        </div>

        <AgentKeyField agent={agent} />
      </div>

      {agent.backends?.includes('ollama') ? <OllamaBackendRow agent={agent} /> : null}

      {/* Terminal action: Install / Update / Uninstall */}
      {runCommand || (isInstalled && agent.uninstall) ? (
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border/50">
          {runCommand ? (
            <button
              type="button"
              onClick={() =>
                submitCommand(runCommand, `${agent.label} ${isInstalled ? 'update' : 'install'}`)
              }
              className={`flex items-center gap-1.5 h-6 rounded-md px-2 text-xs font-medium transition-colors ${
                isInstalled
                  ? 'border border-border bg-accent/40 text-foreground hover:bg-accent'
                  : 'border border-primary bg-primary/10 text-primary hover:bg-primary/20'
              }`}
            >
              <LuTerminal className="h-3 w-3" />
              <span>{runLabel}</span>
            </button>
          ) : null}

          {isInstalled && agent.uninstall ? (
            <button
              type="button"
              onClick={() => pasteCommand(agent.uninstall!, `${agent.label} uninstall`)}
              title="Opens the terminal with the uninstall command pasted — you press Enter"
              className="flex items-center gap-1.5 h-6 rounded-md border border-border px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-destructive hover:border-destructive/40"
            >
              <LuTrash2 className="h-3 w-3" />
              <span>Uninstall…</span>
            </button>
          ) : null}

          {runCommand ? (
            <code
              className="truncate font-mono text-[10px] text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded flex-1 min-w-[140px]"
              data-selectable
            >
              {runCommand}
            </code>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Backend select + model picker for an agent that lists `'ollama'` in its
 * roster `backends` (Phase 96 Theme H) — Native (the agent's own CLI/API) or
 * Ollama, and once Ollama is picked, which installed model. Installed models
 * only: the cloud catalogue is Theme F's own scope, not built here.
 *
 * The fit-for-agents warning (Theme G) is fetched lazily for whichever model
 * is currently selected — one `show` call, not one per row in the dropdown,
 * since a `<select>` can't badge its own closed options anyway.
 */
function OllamaBackendRow({ agent }: { agent: AgentDefinition }) {
  const binding = useUiStore((s) => s.agentBackends[agent.id]);
  const setAgentBackend = useUiStore((s) => s.setAgentBackend);
  const backend = binding?.backend ?? 'native';
  const selectedModel = binding?.model;

  const { data: models, isLoading } = useQuery({
    queryKey: ['ollama-models'],
    queryFn: async () => {
      const result = await bridge()!.ollama.list();
      return result.ok ? result.value.models : [];
    },
    enabled: hasBridge() && backend === 'ollama',
  });

  const { data: ollamaSettings, isLoading: settingsLoading } = useQuery({
    queryKey: ['ollama-settings'],
    queryFn: async () => (await bridge()?.ollama?.settings?.get?.()) ?? EMPTY_OLLAMA_SETTINGS,
    enabled: hasBridge() && backend === 'ollama',
  });

  // When Backend is switched to Ollama with no valid model selected yet, wait for
  // both queries to finish and default to the user's configured Ollama defaultModel
  // (if installed) or the first installed model.
  useEffect(() => {
    if (backend !== 'ollama') return;
    if (isLoading || settingsLoading) return;
    if (!models || models.length === 0 || ollamaSettings === undefined) return;
    if (selectedModel && models.some((m) => m.name === selectedModel)) return;
    const preferred = ollamaSettings.defaultModel;
    const next = preferred && models.some((m) => m.name === preferred) ? preferred : models[0]!.name;
    setAgentBackend(agent.id, { backend: 'ollama', model: next });
  }, [backend, isLoading, settingsLoading, selectedModel, models, ollamaSettings, agent.id, setAgentBackend]);

  const { data: selectedDetail } = useQuery({
    queryKey: ['ollama-model-detail', selectedModel],
    queryFn: async () => {
      const result = await bridge()!.ollama.show({ model: selectedModel! });
      return result.ok ? result.value : null;
    },
    enabled: hasBridge() && backend === 'ollama' && Boolean(selectedModel),
  });

  const fitness =
    selectedDetail && backend === 'ollama' && selectedModel
      ? agentFitness(selectedDetail, effectiveContextLength(selectedDetail))
      : null;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 border-t border-border/50">
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-medium text-muted-foreground">Backend:</span>
        <div className="inline-flex rounded-md border border-border p-0.5 bg-muted/40 text-xs">
          {(['native', 'ollama'] as const).map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setAgentBackend(agent.id, { backend: b, model: binding?.model })}
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                backend === b
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {b === 'native' ? 'Native' : 'Ollama'}
            </button>
          ))}
        </div>
      </div>

      {backend === 'ollama' ? (
        <div className="flex flex-1 min-w-[220px] items-center gap-2">
          <span className="text-[11px] font-medium text-muted-foreground shrink-0">Model:</span>
          <select
            value={binding?.model ?? ''}
            onChange={(e) => setAgentBackend(agent.id, { backend: 'ollama', model: e.target.value || undefined })}
            aria-label={`${agent.label} Ollama model`}
            className="h-7 flex-1 rounded border border-input bg-background px-2 text-xs outline-none focus-visible:border-primary"
          >
            <option value="">
              {isLoading ? 'Loading models…' : models && models.length > 0 ? 'Select a model…' : 'No models installed'}
            </option>
            {(models ?? []).map((m) => (
              <option key={m.name} value={m.name}>
                {m.name}
              </option>
            ))}
          </select>
          {fitness && !fitness.fit ? (
            <span
              title={fitness.reasons.join('; ')}
              className="shrink-0 text-[10px] font-medium text-amber-600 dark:text-amber-400"
            >
              ⚠ not agent-ready
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Settings ▸ Agent ▸ "Headless AI features use" (Phase 96 Theme I) — the wand
 * and Plan with AI run on the primary agent's CLI by default, or on one
 * installed Ollama model through its `/api/chat` (routed in `queries.ts`'s
 * `withHeadlessAiModel`).
 */
function HeadlessAiModelPicker() {
  const model = useUiStore((s) => s.headlessAiOllamaModel);
  const setModel = useUiStore((s) => s.setHeadlessAiOllamaModel);
  const { data: models } = useQuery({
    queryKey: ['ollama-models'],
    queryFn: async () => {
      const result = await bridge()!.ollama.list();
      return result.ok ? result.value.models : [];
    },
    enabled: hasBridge(),
  });

  return (
    <label className="flex flex-wrap items-center gap-2 text-xs" data-setting-key="headlessAiOllamaModel">
      <span className="text-[11px] font-medium text-muted-foreground">Headless AI features use:</span>
      <select
        value={model ?? ''}
        onChange={(e) => setModel(e.target.value || null)}
        aria-label="Headless AI features use"
        className="h-7 min-w-[220px] rounded border border-input bg-background px-2 text-xs outline-none focus-visible:border-primary"
      >
        <option value="">Primary agent</option>
        {model && !(models ?? []).some((m) => m.name === model) ? (
          <option value={model}>{model} (not installed)</option>
        ) : null}
        {(models ?? []).map((m) => (
          <option key={m.name} value={m.name}>
            Ollama · {m.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * Every open repo, each with its own Theme E switch — a hook lives in one
 * repository's own hooks directory, so there is no single global on/off to
 * offer here (Phase 78 Theme E).
 */
function SessionStampingRepos() {
  const { data: repos } = useRepos();

  if (!repos || repos.length === 0) {
    return <p className="text-[11px] text-muted-foreground">No repositories open.</p>;
  }

  return (
    <div className="flex flex-col gap-2">
      {repos.map((repo) => (
        <HookToggleRow key={repo.id} repoId={repo.id} repoName={repo.name} />
      ))}
    </div>
  );
}

function HookToggleRow({ repoId, repoName }: { repoId: string; repoName: string }) {
  const { data: installed, isLoading } = useHookStatus(repoId);
  const setHookInstalled = useSetHookInstalled();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <div className="flex flex-col gap-1">
      <SettingsSwitchRow
        id={repoId}
        label={repoName}
        on={installed ?? false}
        disabled={isLoading || pending}
        testId={`hook-toggle-${repoId}`}
        onToggle={async (_id, next) => {
          setError(null);
          setPending(true);
          try {
            const result = await setHookInstalled(repoId, next);
            if (!result.ok && result.kind === 'error') setError(result.message);
          } finally {
            setPending(false);
          }
        }}
      />
      {error ? <p className="ml-5 text-[11px] text-destructive">{error}</p> : null}
    </div>
  );
}

/** How long a routed-to row stays outlined — long enough to register, short enough to feel transient. */
const FOCUS_HIGHLIGHT_MS = 2000;

function AgentsRoster() {
  const { agents, status, probe } = useAgents();
  const statusById = useMemo(() => new Map(status.map((s) => [s.id, s])), [status]);
  const primaryAgent = useUiStore((s) => s.primaryAgent);
  const setPrimaryAgent = useUiStore((s) => s.setPrimaryAgent);
  const agentModes = useUiStore((s) => s.agentModes);
  const setAgentMode = useUiStore((s) => s.setAgentMode);

  // An agent dropdown's "Configure" click lands here — scroll its card into
  // view and outline it briefly, then let it fade back into the roster.
  // `pendingAgentFocus` is consumed once (cleared on arrival) so a plain
  // later visit to this page never inherits a stale target.
  const pendingAgentFocus = useUiStore((s) => s.pendingAgentFocus);
  const clearPendingAgentFocus = useUiStore((s) => s.clearPendingAgentFocus);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingAgentFocus) return;
    const target = pendingAgentFocus;
    clearPendingAgentFocus();
    document
      .querySelector(`[data-testid="agent-card-${target}"]`)
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setHighlightedId(target);
    const timer = setTimeout(() => setHighlightedId(null), FOCUS_HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [pendingAgentFocus, clearPendingAgentFocus]);

  return (
    <div className="flex flex-col gap-2.5">
      {agents.map((agent) => (
        <AgentCard
          key={agent.id}
          agent={agent}
          status={statusById.get(agent.id)}
          probe={probe}
          isPrimary={agent.id === primaryAgent}
          onSetPrimary={() => setPrimaryAgent(agent.id)}
          mode={agentModes[agent.id] ?? DEFAULT_AGENT_MODE}
          onModeChange={(mode) => setAgentMode(agent.id, mode)}
          highlighted={agent.id === highlightedId}
        />
      ))}
    </div>
  );
}

/**
 * Which roster agent the midnite menu launches.
 *
 * Reads the same roster (`useAgents`) and install status the `+` new-terminal
 * menu already does, so a row here and a row there can never disagree about
 * what's installed. Absent status = unknown = assume installed, matching that
 * menu's own rule — a probe that could not answer must not grey out a working
 * agent. Selecting a row is instant (no confirm): unlike the skill fields, this
 * choice has no destructive failure mode — worst case, the wrong binary name
 * shows up typed-but-not-run in a fresh terminal, exactly like a wrong skill
 * string does today.
 */
function PrimaryAgentPicker() {
  const { agents, status } = useAgents();
  const primaryAgent = useUiStore((s) => s.primaryAgent);
  const setPrimaryAgent = useUiStore((s) => s.setPrimaryAgent);
  const statusById = new Map(status.map((s) => [s.id, s]));

  return (
    <Field settingKey="primaryAgent" label="Primary agent" hint="Which agent the midnite menu opens a fresh session with.">
      <div className="flex flex-wrap gap-1.5">
        {agents.map((agent) => {
          const Icon = resolveAgentIcon(agent);
          const selected = agent.id === primaryAgent;
          const missing = statusById.get(agent.id)?.installed === false;
          return (
            <button
              key={agent.id}
              type="button"
              title={missing ? (agent.install ?? `${agent.command} was not found on your PATH`) : undefined}
              onClick={() => setPrimaryAgent(agent.id)}
              className={`flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors ${
                selected
                  ? 'border-primary bg-primary/10'
                  : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground'
              } ${missing ? 'opacity-60' : ''}`}
            >
              <Icon aria-hidden className="h-3.5 w-3.5 shrink-0" style={{ color: agent.accent }} />
              {agent.label}
            </button>
          );
        })}
      </div>
    </Field>
  );
}

/**
 * Execution mode when triggering skills from the midnite menu:
 * interactive session vs headless print mode.
 */
function SkillExecutionModePicker() {
  const mode = useUiStore((s) => s.skillExecutionMode);
  const setMode = useUiStore((s) => s.setSkillExecutionMode);

  return (
    <Choice<SkillExecutionMode>
      settingKey="skillExecutionMode"
      label="Execution mode"
      hint="Whether triggering a skill opens an interactive session or executes headless in print mode."
      value={mode}
      onChange={setMode}
      options={[
        ['interactive', 'Interactive'],
        ['headless', 'Headless'],
      ]}
    />
  );
}

/**
 * One text field per menu entry, in the menu's own order.
 *
 * Free text rather than a picker over the skills found on disk, and that is a
 * deliberate trade: enumerating `~/.claude/skills` would catch a typo, but it
 * would also refuse every legitimate value that is not a bare skill — a project
 * skill in a repo the app has not opened, a command with arguments, a plain
 * prompt. The failure mode of free text is visible and cheap: the menu opens a
 * terminal with the command typed but NOT run, so a wrong value is something you
 * read before pressing Return.
 *
 * The reset link appears only where the value has drifted from the default, so
 * the row stays quiet for anyone who never changed it.
 *
 * A divider falls between categories, echoing the menu's own separators, so
 * the two never disagree about where one group ends and the next begins.
 */
function SkillFields() {
  const skills = useUiStore((s) => s.agentSkills);
  const setSkill = useUiStore((s) => s.setAgentSkill);
  // Phase 94 Theme F: a count per skill, never a score; and a hint where a command names no skill the app can see.
  const { summaries, ready } = useSkillRunSummaries();
  const known = useKnownSkills(useUiStore((s) => s.selectedRepoId)).data ?? [];

  let lastCategory: string | undefined;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Under each skill, how its runs ended: a count over the runs the ledgers still hold, not a score.
        Green and red are the Check&rsquo;s verdict; everything else is unchecked.
      </p>
      {AGENT_COMMANDS.map(({ id, label, icon: Icon, hint, category }) => {
        const showDivider = lastCategory !== undefined && category !== lastCategory;
        lastCategory = category;
        const value = skills[id];
        const dirty = value !== DEFAULT_AGENT_SKILLS[id];
        return (
          <Fragment key={id}>
            {showDivider ? <hr className="border-border" /> : null}
            <Field label={label} hint={hint}>
              <div className="flex items-center gap-2">
                {/* The menu's own glyph, so a field and its entry are the same thing. */}
                <Icon aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <input
                  type="text"
                  value={value}
                  spellCheck={false}
                  placeholder={DEFAULT_AGENT_SKILLS[id]}
                  aria-label={`Skill for ${label}`}
                  onChange={(event) => setSkill(id, event.target.value)}
                  className="h-7 min-w-0 flex-1 rounded border border-input bg-background px-2 font-mono text-xs outline-none focus-visible:border-primary"
                />
                {dirty ? (
                  <button
                    type="button"
                    onClick={() => setSkill(id, DEFAULT_AGENT_SKILLS[id])}
                    className="h-7 shrink-0 rounded-md border border-border px-2 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    Reset
                  </button>
                ) : null}
              </div>
              <SkillRunTally summary={summaries.get(id)} ready={ready} />
              {unresolvedSlashCommands(value, known).map((command) => (
                <p key={command} data-testid="skill-unresolved-hint" className="text-[11px] text-muted-foreground">
                  {command} is not a skill file this app can see (repo, bundled or ~/.claude). Fine for a
                  built-in command or a skill kept elsewhere.
                </p>
              ))}
            </Field>
          </Fragment>
        );
      })}
    </div>
  );
}

/**
 * Which of each loop's prompt toggles a fresh run starts with.
 *
 * Deliberately only the *defaults*: the base prompt is edited one accordion up
 * (a loop points at a midnite-menu entry by id, so the two cannot drift the
 * way the FAB's old hard-coded copies did), and the per-run boxes live in the
 * panel where you can see the run they apply to. A loop with no declared
 * modifiers says so rather than rendering an empty box.
 */
function LoopDefaultFields() {
  const defaults = useUiStore((s) => s.loopModifierDefaults);
  const setDefault = useUiStore((s) => s.setLoopModifierDefault);
  /*
    The user's own loops (`customLoops`, authored in the FAB panel's Edit mode)
    follow the built-ins, grouped by their own named sections rather than the
    three registry groups — the same rows the panel draws for them.
  */
  const customLoops = useUiStore((s) => s.customLoops);
  const loops: readonly LoopDefinition[] = [...DEFAULT_LOOPS, ...customLoops];

  return (
    <div className="flex flex-col gap-3">
      {loops.map((loop, index) => {
        const Icon = loopIcon(loop.icon);
        return (
          <Fragment key={loop.id}>
            {index > 0 ? <hr className="border-border" /> : null}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                <Icon
                  aria-hidden
                  className={`h-3.5 w-3.5 shrink-0 ${loop.color}`}
                  style={loopSpectrumProps(loop).style}
                />
                {loopLabel(loop)}
              </div>
              {loop.modifiers.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">No toggles.</p>
              ) : (
                /*
                  Grouped the way the panel groups them, so the two surfaces
                  read as one form. Each row answers the same question — does
                  a fresh run start with this on — not "is this in force
                  right now"; `modifier.promptFragment` carries that context
                  as the row's own tooltip rather than a second line of text.
                */
                loopDefaultSections(loop).map((group) => {
                  const modifiers = group.modifiers;
                  if (modifiers.length === 0) return null;
                  return (
                    <Fragment key={group.id}>
                      <h4 className="mt-0.5 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                        {group.label}
                      </h4>
                      {modifiers.map((modifier) => (
                        <SettingsSwitchRow
                          key={modifier.id}
                          id={modifier.id}
                          label={modifier.label}
                          title={modifier.promptFragment}
                          on={defaults[loop.id]?.[modifier.id] ?? modifier.defaultOn}
                          onToggle={(_id, next) => setDefault(loop.id, modifier.id, next)}
                          className="!text-[11px]"
                        />
                      ))}
                    </Fragment>
                  );
                })
              )}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

/**
 * The headed groups a loop's defaults are listed under: a built-in's three
 * registry groups, or a custom loop's own sections followed by the shared Run
 * switches.
 */
function loopDefaultSections(
  loop: LoopDefinition,
): { id: string; label: string; modifiers: LoopDefinition['modifiers'] }[] {
  if (!isCustomLoop(loop)) {
    return LOOP_GROUPS.map((group) => ({
      id: group.id,
      label: group.label,
      modifiers: loop.modifiers.filter((m) => m.group === group.id),
    }));
  }
  return [
    ...loop.sections.map((section) => ({
      id: section.id,
      label: section.label || 'Untitled section',
      modifiers: loop.modifiers.filter((m) => m.section === section.id && m.label.length > 0),
    })),
    { id: 'run', label: 'Run', modifiers: loop.modifiers.filter((m) => m.section === undefined) },
  ];
}

function ClaudeCard({ info, onRefresh }: { info: ClaudeInfo | undefined; onRefresh: () => void }) {
  const [log, setLog] = useState<string | null>(null);
  const logRef = useRef<HTMLPreElement | null>(null);

  const update = useMutation({
    mutationFn: async () => {
      setLog('');
      const result = await bridge()!.agent.claudeUpdate();
      if (result.ok) {
        setLog((current) => `${current ?? ''}\n[exited ${result.exitCode}]`);
        onRefresh();
      } else {
        setLog((current) => `${current ?? ''}\n[failed: ${result.message}]`);
      }
      return result;
    },
  });

  // Output chunks stream on their own event channel while the update runs.
  useEffect(() => {
    const api = bridge();
    if (!api) return;
    return api.agent.onClaudeUpdateData(({ chunk }) => {
      setLog((current) => (current ?? '') + chunk);
    });
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [log]);

  const commands = CLAUDE_COMMANDS[info?.method ?? 'unknown'];

  return (
    <div className="flex flex-col gap-2 rounded border border-border p-3">
      <div className="flex items-center gap-2">
        {!info ? (
          <span className="text-xs text-muted-foreground">Checking…</span>
        ) : info.installed ? (
          <>
            <span className="text-sm font-medium">claude</span>
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs" data-selectable>
              v{info.version ?? '?'}
            </code>
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
              via {info.method}
            </span>
          </>
        ) : (
          <span className="text-xs text-muted-foreground">
            Not installed — paste the install command into the terminal below.
          </span>
        )}
        <span className="ml-auto">
          <IconButton
            icon={LuRefreshCw}
            label="Re-check Claude version"
            size="sm"
            onClick={onRefresh}
          />
        </span>
      </div>

      {info?.binPath ? (
        <code className="truncate font-mono text-[10px] text-muted-foreground" data-selectable>
          {info.binPath}
        </code>
      ) : null}

      <div className="flex flex-wrap gap-1.5">
        {info?.installed ? (
          <>
            <button
              type="button"
              disabled={update.isPending}
              onClick={() => update.mutate()}
              className="h-6 rounded-md border border-primary bg-primary/10 px-2 text-xs transition-colors hover:bg-primary/20 disabled:opacity-50"
            >
              {update.isPending ? 'Updating Claude…' : 'Update Claude'}
            </button>
            <button
              type="button"
              onClick={() => pasteCommand(commands.uninstall)}
              title="Opens the terminal with the command pasted — you press Enter"
              className="h-6 rounded-md border border-border px-2 text-xs text-muted-foreground transition-colors hover:bg-accent"
            >
              Uninstall…
            </button>
          </>
        ) : info ? (
          <button
            type="button"
            onClick={() => pasteCommand(commands.install)}
            className="h-6 rounded-md border border-primary bg-primary/10 px-2 text-xs transition-colors hover:bg-primary/20"
          >
            Install…
          </button>
        ) : null}
      </div>

      {log !== null ? (
        <pre
          ref={logRef}
          className="max-h-48 overflow-auto rounded bg-muted p-2 font-mono text-[10px] leading-relaxed"
          data-selectable
        >
          {log || 'Starting…'}
        </pre>
      ) : null}
    </div>
  );
}

/**
 * Open the terminal panel with `command` typed at a fresh shell's prompt and
 * NOT executed — no trailing newline anywhere in this path. The session opens
 * in the selected worktree like any other new terminal.
 */
function pasteCommand(command: string, title = 'agent setup'): void {
  if (!command) return;
  const ui = useUiStore.getState();
  ui.setTerminalOpen(true);
  const cwd = ui.selectedWorktreePath ?? '.';
  const repoId = ui.selectedRepoId ?? 'default';
  const session = useTerminalStore.getState().openSession({
    kind: 'shell',
    title,
    cwd,
    repoId,
  });
  useTerminalStore.getState().queueInput(session.id, command);
}

function ClaudeHomeTree() {
  // Local expansion state: the Agent page's browse is independent of the
  // Files view's per-repo store — different scope, different lifetime.
  const [expanded, setExpanded] = useState<Record<string, true>>({});
  const [selectedPath, setSelectedPath] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-2">
      <div className="max-h-72 overflow-auto rounded border border-border">
        <FileTree
          scope={{ scope: 'claude-home' }}
          expanded={expanded}
          selectedPath={selectedPath}
          onToggleDir={(relPath) =>
            setExpanded((current) => {
              const next = { ...current };
              if (next[relPath]) delete next[relPath];
              else next[relPath] = true;
              return next;
            })
          }
          onSelectFile={setSelectedPath}
        />
      </div>
      {selectedPath ? (
        <div className="flex max-h-96 min-h-0 flex-col overflow-hidden rounded border border-border">
          <FilePreview key={selectedPath} scope={{ scope: 'claude-home' }} relPath={selectedPath} />
        </div>
      ) : null}
    </div>
  );
}
