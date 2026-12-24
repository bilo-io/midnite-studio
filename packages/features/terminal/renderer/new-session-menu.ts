import type { CSSProperties } from 'react';

import {
  ollamaCommand,
  ollamaOpenArgs,
  type AgentDefinition,
  type AgentProbeState,
  type AgentProfile,
  type AgentStatus,
} from '@midnite/studio-shared';

import type { IconComponent } from '@midnite/studio-frame';
import { agentInstallHint, isAgentUnconfigured } from '@midnite/studio-frame';
import type { TerminalLocalLaunch, TerminalLocalModel } from './host';
import { LOCAL_AGENT_ID, type LocalAgentDefinition } from './local-model-session';

/**
 * The `+` menu's rows, as data.
 *
 * Pure and separate from `new-session-picker.tsx` because the interesting part
 * of this menu is not how it is drawn, it is *which rows are dead and why*:
 * a dozen agents, some uninstalled, and a whole menu disabled for a completely
 * different reason when there is no worktree selected. That is a table of
 * cases, and a table of cases wants a unit test rather than a render.
 */

/**
 * Why an item might be dead.
 *
 * Two reasons, and the worktree one wins: with no worktree there is nowhere to
 * open a session at all, so telling the user how to install OpenClaude would be
 * answering a question they have not reached yet.
 */
export const NO_WORKTREE = 'No worktree selected';

/**
 * The catalog's proprietary/open-source split, for the menu's two sections —
 * not a property of `AgentDefinition` itself, since `packages/shared` stays
 * data-only and this is a presentation grouping, not part of the wire
 * contract. Membership here is what makes an entry read as "proprietary"; a
 * roster id absent from this set lands in Open Source by construction, which
 * is what a new agent like Goose gets by simply not being added to it.
 */
export const PROPRIETARY_IDS = new Set(['claude', 'agy', 'codex', 'cursor', 'copilot', 'grok']);

export type AgentRow = {
  kind: 'agent';
  /** The row's identity in the picker's keyboard order: the agent id. */
  key: string;
  agent: AgentDefinition;
  icon: IconComponent;
  /**
   * The shared install probe has not answered yet and this agent has no
   * status: the row is live (never greyed) but says "checking…" — "unknown"
   * must not read as "installed" nor as "missing".
   */
  checking: boolean;
  /**
   * Accent only while the row is live — see `installReason`'s neighbour
   * below. A greyed-out item painted in a full brand colour reads as
   * available-but-selected rather than unavailable, and the 40% opacity a
   * disabled row already carries is not enough to undo a saturated orange.
   */
  iconStyle: CSSProperties | undefined;
  /**
   * True only when there is nowhere to open a session at all (no worktree
   * selected) — a native-disabled, unclickable row. Kept apart from
   * `unconfigured` on purpose: a row that is merely uninstalled still has a
   * useful click (see below), so it must never end up behind a `disabled`
   * attribute a click handler can't reach.
   */
  disabled: boolean;
  /**
   * True when the agent itself is not installed/configured on this machine.
   * The row still renders greyed out, but stays a real, clickable button —
   * clicking (or Enter) routes to Settings ▸ Agents instead of starting a
   * session. Always `false` when `disabled` is true: with no worktree, the
   * worktree reason wins and there is nothing useful to click through to yet.
   */
  unconfigured: boolean;
  /** The worktree reason wins when both apply — see `NO_WORKTREE`. */
  disabledReason: string | undefined;
};

/**
 * A custom agent (Phase 154 Theme F). `agent` is its base CLI, whose label the row shows on the right.
 * A profile row is never routed to Settings: it is live, or disabled with the reason its base is dead.
 */
export type ProfileRow = {
  kind: 'profile';
  key: `profile:${string}`;
  profile: AgentProfile;
  /** The base CLI; `undefined` when the roster no longer has it. */
  agent: AgentDefinition | undefined;
  icon: IconComponent;
  /** The profile accent, while live. */
  iconStyle: CSSProperties | undefined;
  disabled: boolean;
  disabledReason: string | undefined;
};

export type MenuRow = AgentRow | ProfileRow;

export const BASE_CLI_NOT_FOUND = 'Base CLI not found';

export type AgentSection =
  | { id: 'custom'; label: string; rows: ProfileRow[] }
  | { id: 'proprietary' | 'open-source' | 'local'; label: string; rows: AgentRow[] };

export type BuildAgentSectionsInput = {
  agents: AgentDefinition[];
  /** The mark for an agent row — the host's `resolveAgentIcon`. */
  resolveIcon: (agent: { id: string; icon?: string }) => IconComponent;
  /**
   * What the install probe found, keyed by agent id. **May be shorter than
   * `agents`** — an agent the probe could not answer for is absent, and absent
   * means "assume it works". A probe that failed must never be the reason a
   * working agent is greyed out.
   */
  status: AgentStatus[];
  /** Where the shared probe stands; omit when it is not known. */
  probe?: AgentProbeState;
  /** Whether a worktree is selected; without one there is nowhere to open. */
  hasWorktree: boolean;
  /** Saved custom agents (Phase 154): a "Your agents" section first, sorted by name. None, no section. */
  profiles?: readonly AgentProfile[];
  /**
   * Installed local Ollama models (e.g. from Studio's `useLocalModels` host port).
   * When defined (even empty), a "Local" section is appended with an Ollama row
   * plus one row per installed model using its resolved icon (fallback: `SiOllama`).
   */
  localModels?: readonly TerminalLocalModel[];
  /** The preferred coding CLI for those rows; absent, they open Ollama's own chat. */
  localLaunch?: TerminalLocalLaunch;
};

/**
 * The roster, split into the menu's two sections and annotated with why each
 * row would be dead — everything the picker needs to render without touching
 * `AgentStatus`, `PROPRIETARY_IDS` or the install-hint fallback itself.
 *
 * A section absent from the roster (nothing proprietary installed, say)
 * is omitted rather than returned empty, which is what lets the picker hide a
 * section's header without a second "is this section empty" check of its own.
 */
export function buildAgentSections({
  agents,
  status,
  probe,
  hasWorktree,
  resolveIcon,
  profiles = [],
  localModels,
  localLaunch,
}: BuildAgentSectionsInput): AgentSection[] {
  const toRow = (agent: AgentDefinition): AgentRow => {
    // The worktree reason wins: with nowhere to open a session, a row is
    // truly inert regardless of install status.
    const disabled = !hasWorktree;
    const unconfigured = hasWorktree && isAgentUnconfigured(agent, status);
    const dead = disabled || unconfigured;

    return {
      kind: 'agent',
      key: agent.id,
      agent,
      icon: resolveIcon(agent),
      checking:
        hasWorktree && probe === 'checking' && !status.some((s) => s.id === agent.id),
      iconStyle: dead ? undefined : { color: agent.accent },
      disabled,
      unconfigured,
      // The worktree reason wins: it is the one blocking every row, and an
      // install hint answers a question the user has not reached.
      disabledReason: dead ? (disabled ? NO_WORKTREE : agentInstallHint(agent)) : undefined,
    };
  };

  const proprietary = agents.filter((a) => PROPRIETARY_IDS.has(a.id)).map(toRow);
  const openSource = agents.filter((a) => !PROPRIETARY_IDS.has(a.id)).map(toRow);

  const toProfileRow = (profile: AgentProfile): ProfileRow => {
    const agent = agents.find((a) => a.id === profile.baseAgentId);
    const disabledReason = !hasWorktree
      ? NO_WORKTREE
      : !agent
        ? BASE_CLI_NOT_FOUND
        : isAgentUnconfigured(agent, status)
          ? `${agent.label} is not installed`
          : undefined;
    return {
      kind: 'profile',
      key: `profile:${profile.id}`,
      profile,
      agent,
      icon: resolveIcon({ id: profile.baseAgentId, ...(profile.icon ? { icon: profile.icon } : {}) }),
      iconStyle: disabledReason ? undefined : { color: profile.accent },
      disabled: disabledReason !== undefined,
      disabledReason,
    };
  };

  const sections: AgentSection[] = [];
  if (profiles.length > 0) {
    const sorted = [...profiles].sort((a, b) => a.name.localeCompare(b.name));
    sections.push({ id: 'custom', label: 'Your agents', rows: sorted.map(toProfileRow) });
  }
  if (proprietary.length > 0) {
    sections.push({ id: 'proprietary', label: 'Proprietary', rows: proprietary });
  }
  if (openSource.length > 0) {
    sections.push({ id: 'open-source', label: 'Open Source', rows: openSource });
  }
  if (localModels !== undefined) {
    const localCli = localLaunch?.cli ?? null;
    const command = ollamaCommand(localLaunch?.host ?? null);
    const disabled = !hasWorktree;
    const toLocalRow = (key: string, agent: LocalAgentDefinition): AgentRow => ({
      kind: 'agent',
      key,
      agent,
      icon: resolveIcon(agent),
      checking: false,
      iconStyle: disabled ? undefined : { color: agent.accent },
      disabled,
      unconfigured: false,
      disabledReason: disabled ? NO_WORKTREE : undefined,
    });
    // Chat keeps Ollama's own menu; a CLI needs a model, so it gets the default one.
    const bareModel = localCli ? (localLaunch?.defaultModel ?? null) : null;
    const ollamaAgent: LocalAgentDefinition = {
      id: LOCAL_AGENT_ID,
      label: 'Ollama',
      command,
      args: ollamaOpenArgs(bareModel, localCli),
      local: { model: bareModel, cli: localCli },
      accent: '#F5F5F5',
      icon: 'SiOllama',
    };
    const localRows: AgentRow[] = [toLocalRow('ollama', ollamaAgent)];
    for (const model of localModels) {
      const icon = model.icon ?? 'SiOllama';
      const accent = model.accent ?? '#F5F5F5';
      localRows.push(
        toLocalRow(`ollama:${model.name}`, {
          id: LOCAL_AGENT_ID,
          label: model.name,
          command,
          args: ollamaOpenArgs(model.name, localCli),
          local: { model: model.name, cli: localCli },
          accent,
          icon,
        }),
      );
    }
    sections.push({ id: 'local', label: 'Local', rows: localRows });
  }
  return sections;
}
