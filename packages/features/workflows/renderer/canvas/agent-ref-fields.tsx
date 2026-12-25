import {
  CLAUDE_MIN_COMPACT_TOKENS,
  CLAUDE_MIN_LOCAL_CONTEXT_TOKENS,
  COMPACT_CONTROLLED_AGENTS,
  SUBAGENT_CAPABLE_AGENTS,
  supportsOllamaBackend,
  type AgentProfile,
} from '@midnite/studio-shared';
import type { ReactNode } from 'react';

import { Field, SwitchRow, TextField } from '@midnite/studio-frame';
import { useOptionalWorkflowsHost } from '../host';

const NO_PROFILES: readonly Pick<AgentProfile, 'id' | 'name' | 'baseAgentId'>[] = [];
const NO_ROSTER: readonly { id: string; label: string }[] = [];
/** The picker's value for "an agent typed by its id" — never a profile id (`profile-…`) or a roster value. */
const AGENT_BY_ID = '';
const ROSTER_PREFIX = 'agent:';

const COMPACT_CHOICES = [32_000, 64_000, 100_000, 150_000, 200_000, 400_000];

/** Which agent an AI node runs as, on which model, and how it manages its context. */
export type AgentRef = {
  agentId: string;
  agentProfileId?: string | undefined;
  model?: string | undefined;
  ollamaModel?: string | undefined;
  autoCompactTokens?: number | undefined;
  subagents?: boolean | undefined;
};

/** Merges an {@link AgentRef} patch into a config, dropping cleared fields rather than storing `undefined`. */
export function withAgentRef<T extends AgentRef>(config: T, patch: Partial<AgentRef>): T {
  const merged = { ...config, ...patch };
  for (const key of Object.keys(patch) as (keyof AgentRef)[]) {
    if (merged[key] === undefined) delete merged[key];
  }
  return merged;
}

/**
 * The one agent picker behind every AI node: your custom agents (#1699) first, then the installed CLIs, then
 * a local model to run one on. The lists come through the host; without them the agent and model are typed.
 *
 * `session` nodes (`agent`, a `verify` agent check, an agent-label router) drive a CLI in a terminal, so a
 * local model needs an agent that can run it, and compaction applies. The `ai-*` nodes make one headless
 * call: a local model answers directly, with no agent, and there is nothing to compact.
 */
export function AgentRefFields({
  value,
  onChange,
  agentHint,
  session = false,
  subagents = false,
}: {
  value: AgentRef;
  /** The fields to set; `undefined` clears one. */
  onChange: (patch: Partial<AgentRef>) => void;
  agentHint: string;
  session?: boolean;
  /** Offers the subagents switch, for a node whose work can be split. */
  subagents?: boolean;
}) {
  const host = useOptionalWorkflowsHost();
  // `undefined` until the list has loaded: a saved custom agent is not called deleted before then.
  const loaded = host?.useAgentProfiles?.();
  const roster = host?.useAgentRoster?.() ?? NO_ROSTER;
  const localModels = host?.useLocalModels?.();
  const profiles = loaded ?? NO_PROFILES;
  const profileId = value.agentProfileId;
  const profile = profileId ? profiles.find((entry) => entry.id === profileId) : undefined;
  // An app with no custom-agents port (the Agents app) cannot run a custom agent at all (#1713).
  const unavailable = profileId !== undefined && host !== null && host.useAgentProfiles === undefined;
  // #1699: a deleted custom agent runs as its roster agent; the form says so rather than failing silently.
  const deleted = profileId !== undefined && loaded !== undefined && profile === undefined;
  const listed = roster.some((agent) => agent.id === value.agentId);
  const showPicker = profiles.length > 0 || roster.length > 0 || profileId !== undefined;

  /** Sets the agent, letting go of a local model the new one cannot run. */
  const setAgent = (agentId: string): Partial<AgentRef> => ({
    agentId,
    ...(session && value.ollamaModel && !supportsOllamaBackend(agentId) ? { ollamaModel: undefined } : {}),
  });
  const pick = (next: string) => {
    if (next.startsWith(ROSTER_PREFIX)) {
      onChange({ agentProfileId: undefined, ...setAgent(next.slice(ROSTER_PREFIX.length)) });
      return;
    }
    const chosen = profiles.find((entry) => entry.id === next);
    if (chosen) {
      onChange({ agentProfileId: chosen.id, agentId: chosen.baseAgentId, model: undefined, ollamaModel: undefined });
    } else if (next === AGENT_BY_ID) {
      // From a custom agent this keeps its base agent; from a listed one it clears the id, to type another.
      onChange({ agentProfileId: undefined, ...(profileId === undefined && listed ? { agentId: '' } : {}) });
    }
  };

  // The custom agent brings its own model; a saved one still loading is not offered another meanwhile.
  const ownModel = profileId !== undefined && !deleted && !unavailable;
  const canRunLocally = !session || supportsOllamaBackend(value.agentId);

  return (
    <>
      {showPicker ? (
        <Picker
          label="Run as"
          hint="One of your agents (its prompt, model and tools), or an installed agent."
          value={profileId ?? (listed ? `${ROSTER_PREFIX}${value.agentId}` : AGENT_BY_ID)}
          onChange={pick}
        >
          {/* "Your agents" first, as in every agent picker. */}
          {profiles.length > 0 ? (
            <optgroup label="Your agents">
              {profiles.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </optgroup>
          ) : null}
          {deleted ? <option value={profileId}>Deleted agent</option> : null}
          {unavailable ? <option value={profileId}>Custom agent (unavailable here)</option> : null}
          <optgroup label="Agents">
            {roster.map((agent) => (
              <option key={agent.id} value={`${ROSTER_PREFIX}${agent.id}`}>
                {agent.label}
              </option>
            ))}
            <option value={AGENT_BY_ID}>{roster.length > 0 ? 'Another agent, by id' : 'Roster agent (by id)'}</option>
          </optgroup>
        </Picker>
      ) : null}
      {deleted ? (
        <p role="status" className="text-xs text-amber-600 dark:text-amber-400">
          This custom agent was deleted, so the node runs as {value.agentId || 'its roster agent'}.
        </p>
      ) : null}
      {unavailable ? (
        <p role="status" className="text-xs text-amber-600 dark:text-amber-400">
          This app has no custom agents, so the node runs as {value.agentId || 'its roster agent'}, not as the saved agent.
        </p>
      ) : null}
      {profile || (listed && profileId === undefined) ? null : (
        <Field label="Agent" hint={agentHint}>
          <TextField label="Agent" value={value.agentId} onChange={(agentId) => onChange(setAgent(agentId))} placeholder="claude" />
        </Field>
      )}
      {ownModel ? null : (
        <>
          {canRunLocally || value.ollamaModel ? (
            <LocalModelField
              models={localModels}
              value={value.ollamaModel}
              onChange={(ollamaModel) => onChange(ollamaModel ? { ollamaModel, model: undefined } : { ollamaModel })}
              hint={
                session
                  ? 'Run this agent on a local Ollama model instead of its own.'
                  : 'Send this to a local Ollama model instead of an agent.'
              }
            />
          ) : null}
          {value.ollamaModel ? null : (
            <Field label="Model" hint="Optional — the agent's own --model flag, when it has one.">
              <TextField label="Model" value={value.model ?? ''} onChange={(model) => onChange({ model: model || undefined })} />
            </Field>
          )}
        </>
      )}
      {session ? <CompactField value={value} onChange={onChange} /> : null}
      {subagents && SUBAGENT_CAPABLE_AGENTS.has(value.agentId) ? (
        <SwitchRow
          id="subagents"
          label="Use subagents for parallel work"
          title="This agent leads the step and gives parallel tasks of the same kind to its own subagents."
          on={value.subagents !== false}
          onToggle={(_id, on) => onChange({ subagents: on ? undefined : false })}
        />
      ) : null}
    </>
  );
}

function Picker({
  label,
  hint,
  value,
  onChange,
  disabled,
  children,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Field label={label} hint={hint}>
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-md border border-input bg-background px-1.5 py-1 text-xs outline-none focus:ring-1 focus:ring-ring disabled:opacity-60"
      >
        {children}
      </select>
    </Field>
  );
}

function LocalModelField({
  models,
  value,
  onChange,
  hint,
}: {
  /** The installed models; `undefined` when this app cannot list them, so the name is typed. */
  models: readonly string[] | undefined;
  value: string | undefined;
  onChange: (next: string | undefined) => void;
  hint: string;
}) {
  if (!models) {
    return (
      <Field label="Local model" hint={`Optional — ${hint.charAt(0).toLowerCase()}${hint.slice(1)}`}>
        <TextField
          label="Local model"
          value={value ?? ''}
          onChange={(next) => onChange(next || undefined)}
          placeholder="llama3.2"
        />
      </Field>
    );
  }
  return (
    <Picker label="Local model" hint={hint} value={value ?? ''} onChange={(next) => onChange(next || undefined)}>
      <option value="">{models.length > 0 ? 'None — use the agent’s own model' : 'None found — is Ollama running?'}</option>
      {models.map((name) => (
        <option key={name} value={name}>
          {name}
        </option>
      ))}
      {value && !models.includes(value) ? <option value={value}>{value} (not installed)</option> : null}
    </Picker>
  );
}

function CompactField({ value, onChange }: { value: AgentRef; onChange: (patch: Partial<AgentRef>) => void }) {
  const controlled = COMPACT_CONTROLLED_AGENTS.has(value.agentId);
  const claudeMin = value.ollamaModel ? CLAUDE_MIN_LOCAL_CONTEXT_TOKENS : CLAUDE_MIN_COMPACT_TOKENS;
  const min = value.agentId === 'claude' ? claudeMin : 0;
  const saved = value.autoCompactTokens;
  const choices = COMPACT_CHOICES.filter((tokens) => tokens >= min);
  if (saved !== undefined && !choices.includes(saved)) choices.unshift(saved);
  return (
    <Picker
      label="Auto-compact"
      hint={
        controlled
          ? 'When the agent summarises its conversation to free up context. Automatic fits the model.'
          : 'This agent decides for itself when to compact. Claude and Codex can be given a limit.'
      }
      value={controlled && saved !== undefined ? String(saved) : ''}
      disabled={!controlled}
      onChange={(next) => onChange({ autoCompactTokens: next ? Number(next) : undefined })}
    >
      <option value="">Automatic</option>
      {choices.map((tokens) => (
        <option key={tokens} value={tokens}>
          At {Math.round(tokens / 1000)}k tokens
        </option>
      ))}
    </Picker>
  );
}
