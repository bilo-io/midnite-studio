import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';

import {
  applyFilePatches,
  branchExists,
  buildFilePatch,
  captureChanges,
  createAgentWorktree,
  parseUnifiedDiff,
  reattachAgentWorktree,
  removeAgentWorktree,
  snapshotTree,
  splitFilePatch,
} from '@midnite/studio-git-engine';
import {
  CHAT_ENGINE_OLLAMA,
  changeSetNeedsReview,
  chatTitleFromText,
  chatWorktreeBranch,
  redactOutbound,
  redactOutboundMessages,
  redactionTotal,
  deriveChangeSetStatus,
  deriveFileStatus,
  failure,
  ok,
  defaultTrustFor,
  patchConcerns,
  reduceChangeSet,
  reportedModelMatches,
  resolveProvenance,
  type AgentDefinition,
  type Chat,
  type ChatAttachment,
  type ChatChangeDecision,
  type ChatChangedFile,
  type ChatChangeSet,
  type ChatEngineSession,
  type ChatEvent,
  type ChatMessage,
  type ChatMode,
  type ChatSummary,
  type ChatUsage,
  type FileDiff,
  type ChatWorktree,
  type GitOpResult,
  type LoopModel,
  type NewAgentAuditRecord,
  type OutboundSecret,
  type Redaction,
  type UnifiedSessionViewMode,
  siblingWorktreePath,
} from '@midnite/studio-shared';

import { runProcess, type ProcessSink, type SpawnFn } from '@midnite/studio-runtime';
import { buildOllamaMessages, buildTurnPrompt } from './chat-prompt';
import type { ChatStore } from './chat-store';
import { buildInvocation, type ParsedEvent } from './engines';

/**
 * The Chats backend: owns every chat, runs turns, and applies reviewed changes.
 *
 * One service instance per app (see `ipc/chats-handlers.ts`); everything it
 * touches outside memory arrives through {@link ChatServiceDeps}, so a test
 * drives it with a fake CLI, a memory store and a recording emitter.
 *
 * **A turn.** `send` appends the user message and an empty streaming assistant
 * message, answers at once, and runs the turn in the background: it picks the
 * working directory, spawns the roster CLI through `runProcess` (the same spawn
 * engine Docs' Ask AI uses) with its streaming output format, feeds each stdout
 * chunk through the engine's parser, and pushes text to the renderer as it
 * arrives.
 *
 * **The working directory.** An `edit` turn on a repo runs in the chat's own
 * linked worktree (`ChatWorktree`): made on the chat's first editing turn, on a
 * `chat/<slug>-<id>` branch from the repo's HEAD, placed beside the repo the way
 * every app-made worktree is (`siblingWorktreePath`), and reused by every later
 * turn — CLIs key their sessions by directory, so one stable path is what keeps
 * `--resume` working. It is an ordinary worktree: the graph, the worktree list
 * and the user's own `git worktree list` all show it, and its branch is theirs
 * to keep working on. An `ask` turn runs there too once it exists (same
 * session, and the agent sees its own earlier edits), otherwise in the repo;
 * a chat with no repo runs in a scratch directory.
 *
 * **Review.** An `edit` turn snapshots the worktree's state as a tree when it
 * starts and again when it ends (`snapshotTree`, through a throwaway index), and
 * the difference becomes the turn's change set — accept applies it to the
 * user's own checkout, reject leaves it on the chat's branch only. A turn that
 * errors or is stopped still reports what it changed, since those edits stay
 * in the worktree either way.
 *
 * **Deleting a chat** removes its worktree (edits there are discarded — the
 * delete dialog says so) and its branch only when the branch has no commits of
 * its own, so no commit is ever orphaned.
 *
 * **Cancel** kills the process group (`runProcess`'s handle) or aborts the
 * Ollama request, and settles the message as `cancelled` keeping the text so far.
 */

/** A turn that runs longer than this is killed — a hung CLI must not hold a chat forever. */
export const CHAT_TURN_TIMEOUT_MS = 30 * 60_000;
/** How often a streaming chat is flushed to disk. */
const SAVE_DEBOUNCE_MS = 800;
/** Activity chips kept per message. */
const ACTIVITY_CAP = 40;

type Repo = { id: string; path: string; name: string };

/**
 * A custom agent made ready for one chat turn (Phase 154 follow-up) — the shape of the companion's headless
 * run, declared here because a feature never imports another. `extraArgs` go before the turn's prompt word
 * (the agent's model, its private MCP socket, its prompt file flag); `promptPrefix` is the prompt file's text
 * for a base CLI that takes it ahead of the question; `release` closes the private socket when the turn ends.
 * `missing`: the agent was deleted. `error`: it cannot run as itself, so nothing runs.
 */
export type ChatProfileRun =
  | {
      kind: 'ready';
      name: string;
      agent: AgentDefinition;
      extraArgs: string[];
      promptPrefix: string | null;
      /** #1713: hand the spawned child over so the agent breaker can stop the run (it has no pty to interrupt). */
      attach?: (handle: { kill: () => void }) => void;
      /** #1718: why the agent breaker stopped the run ("Stopped: the limit of …"), or `null`; read once it settles. */
      stopReason?: () => string | null;
      release: () => Promise<void>;
    }
  | { kind: 'missing' }
  | { kind: 'error'; message: string };

export const CUSTOM_AGENTS_NEED_STUDIO = 'Custom agents need Midnite Studio, so this chat cannot run as one here.';

export type ChatServiceDeps = {
  store: ChatStore;
  agents: () => Promise<AgentDefinition[]>;
  /** Resolves an open repo by id; `null` when it is no longer open. */
  resolveRepo: (repoId: string) => Promise<Repo | null> | Repo | null;
  emit: (event: ChatEvent) => void;
  /**
   * Where the old per-turn private copies lived (before chats used worktrees).
   * Nothing is written here any more; it is only emptied, so a copy left by an
   * older build does not sit on disk forever.
   */
  sandboxRoot: string;
  /** The working directory of a chat with no repo: `<scratchRoot>/<chatId>`. */
  scratchRoot: string;
  spawn?: SpawnFn | undefined;
  /**
   * The one API key the engine being started needs, as its environment variable (Phase 121 Theme I) —
   * `{ ANTHROPIC_API_KEY: ... }` for Claude, `{}` for an engine with no stored key. Read from the vault by
   * main at spawn, supplied by the composer so chats never import the vault, and merged into this turn's
   * child alone.
   */
  engineEnv?: ((agentId: string) => Promise<Record<string, string>>) | undefined;
  /** Prepares a custom agent for one turn; absent where custom agents cannot run (the chat then refuses). */
  profileRun?: ((profileId: string, cwd: string) => Promise<ChatProfileRun>) | undefined;
  /** Streamed Ollama chat; absent means Ollama is unavailable. */
  ollamaStream?:
    | ((req: {
        model: string;
        messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
        signal: AbortSignal;
        onDelta: (text: string) => void;
        onThinking?: (text: string) => void;
        onUsage?: (usage: ChatUsage) => void;
      }) => Promise<string>)
    | undefined;
  timeoutMs?: number | undefined;
  /**
   * The audit trail's write entry point (Phase 121 Theme G), supplied by the composer so chats never import
   * the runtime trail's host. Fire-and-forget and total: a throw here is swallowed, an audit failure must not
   * break a turn.
   */
  audit?: ((record: NewAgentAuditRecord) => void) | undefined;
  /**
   * The MCP allowlist's gate (Phase 121 Theme C), supplied by the composer so chats never import the runtime
   * allowlist. Resolves to the names of the MCP servers in the repo that are not approved (new, edited since
   * approval, or held); a turn that would load them is refused until they are approved in the Tools view. Not
   * asked for Ollama chats (no agent CLI loads MCP servers) or for chats with no repo.
   */
  mcpGate?: ((repoId: string) => Promise<readonly string[]>) | undefined;
  /**
   * The vault's secret values (and the canaries), supplied by the composer so chats never import the vault
   * (Phase 121 Theme D). Every prompt and Ollama request body is scrubbed against them, and against
   * `SECRET_PATTERNS` by shape, before it leaves the process. Absent: only the patterns run.
   */
  outboundSecrets?: (() => Promise<readonly OutboundSecret[]>) | undefined;
  now?: () => number;
  newId?: () => string;
  /** The git-engine seam — injectable so a test need not make real worktrees. */
  git?: Partial<GitSeam> | undefined;
  /** Pre-flight guard before starting a turn (e.g. unified session runner lock, Phase 146). */
  beforeSend?: ((chat: Chat) => Promise<GitOpResult> | GitOpResult) | undefined;
  /** Called after a turn settles (used by unified session coordinator to release ownership / sync session id). */
  onTurnEnd?: ((chat: Chat) => Promise<void> | void) | undefined;
};

export type GitSeam = {
  createAgentWorktree: typeof createAgentWorktree;
  reattachAgentWorktree: typeof reattachAgentWorktree;
  removeAgentWorktree: typeof removeAgentWorktree;
  branchExists: typeof branchExists;
  snapshotTree: typeof snapshotTree;
  captureChanges: typeof captureChanges;
  applyFilePatches: typeof applyFilePatches;
  /** Whether a worktree directory is still on disk. */
  exists: (path: string) => boolean;
};

type RunHandle = {
  cancelled: boolean;
  kill: (() => void) | null;
  controller: AbortController;
  assistantId: string;
  /** What outbound redaction scrubbed from this turn's prompt (Phase 121 D); replaced by each attempt, never summed. */
  redactions: Redaction[];
  /** A canary value was in the outbound prompt. */
  canary: boolean;
};

export type ChatService = ReturnType<typeof createChatService>;

const oneLine = (text: string, max = 90): string => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

/** A few `+`/`-` lines for the inline card — enough to recognise the change. */
function previewLines(file: { hunks: { text: string }[]; binary: boolean }): string[] {
  if (file.binary) return ['Binary file'];
  const lines: string[] = [];
  for (const hunk of file.hunks) {
    for (const line of hunk.text.split('\n').slice(1)) {
      if ((line.startsWith('+') || line.startsWith('-')) && line.trim().length > 1) lines.push(line.slice(0, 160));
      if (lines.length >= 6) return lines;
    }
  }
  return lines;
}

export function createChatService(deps: ChatServiceDeps) {
  const now = deps.now ?? Date.now;
  const newId = deps.newId ?? randomUUID;
  const git: GitSeam = {
    createAgentWorktree,
    reattachAgentWorktree,
    removeAgentWorktree,
    branchExists,
    snapshotTree,
    captureChanges,
    applyFilePatches,
    exists: existsSync,
    ...deps.git,
  };

  const chats = new Map<string, Chat>();
  const running = new Map<string, RunHandle>();
  /** Chats whose send is between its `running` check and `running.set` (awaiting `beforeSend`). */
  const starting = new Set<string>();
  const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /**
   * Throwaway chats (Phase 110 Theme F — the Prompt Lab's comparison run): memory only, never listed, never
   * announced with a `chat` event, and removed as soon as their one turn ends, so a renderer that reloads
   * mid-run leaves nothing on disk or in the Chats list.
   */
  const ephemeral = new Set<string>();
  let loaded = false;

  // --- state helpers ---------------------------------------------------------------

  const needsReview = (chat: Chat): boolean =>
    chat.messages.some((m) => m.changeSet !== undefined && changeSetNeedsReview(m.changeSet));

  const summaryOf = (chat: Chat): ChatSummary => {
    const last = [...chat.messages].reverse().find((m) => m.text.trim().length > 0);
    return {
      id: chat.id,
      title: chat.title,
      engine: chat.engine,
      model: chat.model,
      mode: chat.mode,
      repoId: chat.repoId,
      repoName: chat.repoName,
      pinned: chat.pinned,
      createdAt: chat.createdAt,
      updatedAt: chat.updatedAt,
      messageCount: chat.messages.length,
      preview: last ? oneLine(last.text) : '',
      running: running.has(chat.id),
      pendingChanges: needsReview(chat),
      worktree: chat.worktree ?? null,
      ...(chat.linkedTerminalId ? { linkedTerminalId: chat.linkedTerminalId } : {}),
      ...(chat.preferredView ? { preferredView: chat.preferredView } : {}),
    };
  };

  const persist = async (chat: Chat): Promise<void> => {
    if (ephemeral.has(chat.id)) return;
    const timer = saveTimers.get(chat.id);
    if (timer) {
      clearTimeout(timer);
      saveTimers.delete(chat.id);
    }
    await deps.store.save(chat);
  };

  const persistSoon = (chat: Chat): void => {
    // A deleted chat is never written back: a late delta would otherwise resurrect its file.
    if (ephemeral.has(chat.id) || chats.get(chat.id) !== chat || saveTimers.has(chat.id)) return;
    const timer = setTimeout(() => {
      saveTimers.delete(chat.id);
      void deps.store.save(chat);
    }, SAVE_DEBOUNCE_MS);
    timer.unref?.();
    saveTimers.set(chat.id, timer);
  };

  const emitChat = (chatId: string): void => {
    if (!ephemeral.has(chatId)) deps.emit({ kind: 'chat', chatId });
  };

  const ensureLoaded = async (): Promise<void> => {
    if (loaded) return;
    loaded = true;
    for (const chat of await deps.store.loadAll()) {
      // A turn that was streaming when the app died can never finish.
      for (const message of chat.messages) {
        if (message.status === 'streaming') {
          message.status = 'cancelled';
          message.error = message.error ?? 'The app closed before this answer finished.';
        }
      }
      chats.set(chat.id, chat);
    }
    // Legacy: older builds ran edit turns in private copies here.
    await rm(deps.sandboxRoot, { recursive: true, force: true }).catch(() => undefined);
  };

  const repoFor = async (chat: Chat): Promise<{ path: string; name: string } | null> => {
    if (chat.repoId) {
      const repo = await deps.resolveRepo(chat.repoId);
      if (repo) return { path: repo.path, name: repo.name };
    }
    // The repo was closed since: fall back to the path recorded at creation, if it is still there.
    if (chat.repoPath && existsSync(chat.repoPath)) return { path: chat.repoPath, name: chat.repoName ?? basename(chat.repoPath) };
    return null;
  };

  // --- CRUD -------------------------------------------------------------------------

  async function list(): Promise<ChatSummary[]> {
    await ensureLoaded();
    return [...chats.values()].filter((c) => !ephemeral.has(c.id)).map(summaryOf).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async function get(id: string): Promise<GitOpResult<{ chat: Chat }>> {
    await ensureLoaded();
    const chat = chats.get(id);
    return chat ? ok({ chat }) : failure('That chat no longer exists.');
  }

  async function create(req: {
    engine: string;
    agentProfileId?: string | null | undefined;
    model: string | null;
    mode: ChatMode;
    repoId: string | null;
    ephemeral?: boolean | undefined;
  }): Promise<GitOpResult<{ chat: Chat }>> {
    await ensureLoaded();
    let repo: Repo | null = null;
    if (req.repoId) {
      repo = (await deps.resolveRepo(req.repoId)) ?? null;
      if (!repo) return failure('That repository is not open.');
    }
    const at = now();
    const chat: Chat = {
      id: newId(),
      title: 'New chat',
      engine: req.engine,
      ...(req.agentProfileId ? { agentProfileId: req.agentProfileId } : {}),
      model: req.model,
      mode: req.mode,
      repoId: repo?.id ?? null,
      repoName: repo?.name ?? null,
      repoPath: repo?.path ?? null,
      pinned: false,
      createdAt: at,
      updatedAt: at,
      messages: [],
      session: null,
    };
    chats.set(chat.id, chat);
    if (req.ephemeral) ephemeral.add(chat.id);
    await persist(chat);
    emitChat(chat.id);
    return ok({ chat });
  }

  async function update(req: {
    id: string;
    title?: string | undefined;
    pinned?: boolean | undefined;
    engine?: string | undefined;
    agentProfileId?: string | null | undefined;
    model?: string | null | undefined;
    mode?: ChatMode | undefined;
    repoId?: string | null | undefined;
    linkedTerminalId?: string | undefined;
    preferredView?: UnifiedSessionViewMode | undefined;
    session?: ChatEngineSession | null | undefined;
  }): Promise<GitOpResult<{ chat: Chat }>> {
    await ensureLoaded();
    const chat = chats.get(req.id);
    if (!chat) return failure('That chat no longer exists.');
    const settings = req.engine !== undefined || req.agentProfileId !== undefined || req.model !== undefined || req.mode !== undefined || req.repoId !== undefined;
    if (settings && running.has(chat.id)) return failure('Wait for the answer to finish (or stop it) before changing the chat settings.');

    if (req.title !== undefined) chat.title = req.title;
    if (req.pinned !== undefined) chat.pinned = req.pinned;
    if (req.linkedTerminalId !== undefined) chat.linkedTerminalId = req.linkedTerminalId;
    if (req.preferredView !== undefined) chat.preferredView = req.preferredView;
    if (req.session !== undefined) chat.session = req.session;
    // A different custom agent is a different prompt and tool set: the CLI's own session cannot carry over.
    const profileChanged =
      (req.agentProfileId !== undefined || req.engine !== undefined) && (req.agentProfileId ?? null) !== (chat.agentProfileId ?? null);
    if (req.agentProfileId !== undefined || req.engine !== undefined) {
      if (req.agentProfileId) chat.agentProfileId = req.agentProfileId;
      else delete chat.agentProfileId;
    }
    if (profileChanged) chat.session = null;
    if (req.engine !== undefined && req.engine !== chat.engine) {
      chat.engine = req.engine;
      // A model id means nothing to a different engine, and its session cannot resume.
      chat.model = req.model === undefined ? null : req.model;
      chat.session = null;
    } else if (req.model !== undefined) {
      chat.model = req.model;
    }
    if (req.mode !== undefined) chat.mode = req.mode;
    if (req.repoId !== undefined && req.repoId !== chat.repoId) {
      if (req.repoId === null) {
        chat.repoId = null;
        chat.repoName = null;
        chat.repoPath = null;
      } else {
        const repo = await deps.resolveRepo(req.repoId);
        if (!repo) return failure('That repository is not open.');
        chat.repoId = repo.id;
        chat.repoName = repo.name;
        chat.repoPath = repo.path;
      }
      // The worktree belongs to the old repo. It stays on disk as an ordinary
      // branch the user can keep or remove from the graph; the chat moves on.
      chat.worktree = null;
    }
    // Pinning and renaming are bookkeeping; they must not float a chat to the top of "recent".
    if (settings) chat.updatedAt = now();
    await persist(chat);
    emitChat(chat.id);
    return ok({ chat });
  }

  const changeSetIds = (chat: Chat): string[] =>
    chat.messages.flatMap((m) => (m.changeSet ? [m.changeSet.id] : []));

  async function remove(ids: readonly string[]): Promise<GitOpResult> {
    await ensureLoaded();
    for (const id of ids) {
      const chat = chats.get(id);
      if (!chat) continue;
      const handle = running.get(id);
      if (handle) cancelHandle(handle);
      chats.delete(id);
      ephemeral.delete(id);
      const timer = saveTimers.get(id);
      if (timer) clearTimeout(timer);
      saveTimers.delete(id);
      await deps.store.removePatches(changeSetIds(chat));
      await deps.store.remove(id);
      if (chat.worktree) await git.removeAgentWorktree(chat.worktree.repoPath, chat.worktree).catch(() => undefined);
      await rm(join(deps.scratchRoot, id), { recursive: true, force: true }).catch(() => undefined);
      deps.emit({ kind: 'removed', chatId: id });
    }
    return ok();
  }

  // --- turns ------------------------------------------------------------------------

  function cancelHandle(handle: RunHandle): void {
    handle.cancelled = true;
    handle.controller.abort();
    handle.kill?.();
  }

  async function cancel(chatId: string): Promise<GitOpResult> {
    const handle = running.get(chatId);
    if (!handle) return ok();
    cancelHandle(handle);
    return ok();
  }

  async function send(req: {
    chatId: string;
    text?: string | undefined;
    attachments?: ChatAttachment[] | undefined;
    fromMessageId?: string | undefined;
  }): Promise<GitOpResult<{ messageId: string }>> {
    await ensureLoaded();
    const chat = chats.get(req.chatId);
    if (!chat) return failure('That chat no longer exists.');
    if (running.has(chat.id) || starting.has(chat.id)) return failure('This chat is already answering. Stop it first.');

    // Validate before taking the runner lock, so a rejected send never holds it.
    let text = req.text;
    let attachments = req.attachments;
    let resendIndex = -1;
    if (req.fromMessageId !== undefined) {
      const index = chat.messages.findIndex((m) => m.id === req.fromMessageId);
      const original = chat.messages[index];
      if (!original || original.role !== 'user') return failure('That message cannot be re-sent.');
      text = text ?? original.text;
      attachments = attachments ?? original.attachments;
      resendIndex = index;
    }
    const body = (text ?? '').trim();
    if (body.length === 0 && (attachments?.length ?? 0) === 0) return failure('Write a message first.');

    // `starting` closes the window between the `running` check and `running.set`
    // below: `beforeSend` awaits, and a second send in that gap would otherwise
    // start a second turn on the same engine session.
    starting.add(chat.id);
    let locked = false;
    let started = false;
    try {
      if (deps.beforeSend) {
        const guard = await deps.beforeSend(chat);
        if (!guard.ok) return guard;
        locked = true;
      }
      const result = await startTurn(chat, body, attachments, resendIndex);
      started = true;
      return result;
    } finally {
      starting.delete(chat.id);
      if (locked && !started) void Promise.resolve(deps.onTurnEnd?.(chat)).catch(() => undefined);
    }
  }

  async function startTurn(
    chat: Chat,
    body: string,
    attachments: ChatAttachment[] | undefined,
    resendIndex: number,
  ): Promise<GitOpResult<{ messageId: string }>> {
    if (resendIndex >= 0) {
      const dropped = chat.messages.splice(resendIndex);
      // The engine's own conversation still contains the dropped turns.
      chat.session = null;
      await deps.store.removePatches(dropped.flatMap((m) => (m.changeSet ? [m.changeSet.id] : [])));
    }

    const at = now();
    const user: ChatMessage = {
      id: newId(),
      role: 'user',
      text: body,
      createdAt: at,
      status: 'done',
      // Stamped here, main-side, so the tag a thread persists does not depend on what the renderer said.
      ...(attachments && attachments.length > 0
        ? { attachments: attachments.map((a) => ({ ...a, provenance: resolveProvenance({ ...a.provenance, origin: a.provenance?.origin && defaultTrustFor(a.provenance.origin) === 'untrusted' ? a.provenance.origin : 'attachment' }, 'attachment') })) }
        : {}),
    };
    const assistant: ChatMessage = {
      id: newId(),
      role: 'assistant',
      text: '',
      createdAt: at + 1,
      status: 'streaming',
      engine: chat.engine,
      model: chat.model,
    };
    const history = [...chat.messages];
    if (chat.title === 'New chat') chat.title = chatTitleFromText(body || attachments?.[0]?.name || '');
    chat.messages.push(user, assistant);
    chat.updatedAt = at;
    await persist(chat);
    deps.emit({ kind: 'message', chatId: chat.id, message: user });
    deps.emit({ kind: 'message', chatId: chat.id, message: assistant });
    emitChat(chat.id);

    const handle: RunHandle = { cancelled: false, kill: null, controller: new AbortController(), assistantId: assistant.id, redactions: [], canary: false };
    running.set(chat.id, handle);
    void runTurn(chat, history, user, assistant, handle).finally(() => {
      running.delete(chat.id);
      emitChat(chat.id);
      void Promise.resolve(deps.onTurnEnd?.(chat)).catch(() => undefined);
      if (ephemeral.has(chat.id)) void remove([chat.id]);
    });
    return ok({ messageId: assistant.id });
  }

  /** Append streamed text to the assistant message and tell the renderer. */
  const pushDelta = (chat: Chat, message: ChatMessage, text: string): void => {
    if (text.length === 0 || chats.get(chat.id) !== chat) return;
    closeThinking(message);
    message.text += text;
    deps.emit({ kind: 'delta', chatId: chat.id, messageId: message.id, text });
    persistSoon(chat);
  };

  /**
   * Thinking bursts, timed: a burst opens on its first chunk and closes on the
   * next thing that is not thinking (text, a tool call, the end of the turn), so
   * `thinkingMs` is time spent reasoning rather than the whole turn.
   */
  const thinkingSince = new Map<string, number>();

  const closeThinking = (message: ChatMessage): void => {
    const since = thinkingSince.get(message.id);
    if (since === undefined) return;
    thinkingSince.delete(message.id);
    message.thinkingMs = (message.thinkingMs ?? 0) + Math.max(0, now() - since);
  };

  const pushThinking = (chat: Chat, message: ChatMessage, text: string): void => {
    if (text.length === 0) return;
    if (!thinkingSince.has(message.id)) thinkingSince.set(message.id, now());
    message.thinking = (message.thinking ?? '') + text;
    deps.emit({ kind: 'thinking', chatId: chat.id, messageId: message.id, text });
    persistSoon(chat);
  };

  const pushUsage = (chat: Chat, message: ChatMessage, usage: ChatUsage): void => {
    message.usage = usage;
    deps.emit({ kind: 'usage', chatId: chat.id, messageId: message.id, usage });
  };

  const pushActivity = (chat: Chat, message: ChatMessage, line: string): void => {
    const lines = message.activity ?? [];
    closeThinking(message);
    if (lines.length >= ACTIVITY_CAP || lines[lines.length - 1] === line) return;
    message.activity = [...lines, line];
    deps.emit({ kind: 'activity', chatId: chat.id, messageId: message.id, line });
  };

  type TurnResult = { error?: string; sessionId?: string; finalText?: string; timedOut?: boolean };

  /**
   * The chat's worktree, made or restored as needed: reused while it is on
   * disk, put back on its branch if only the directory went, made fresh
   * otherwise. Persisted on the chat the moment it changes.
   */
  async function ensureWorktree(chat: Chat, repo: { path: string; name: string }): Promise<GitOpResult<ChatWorktree>> {
    const known = chat.worktree && chat.worktree.repoPath === repo.path ? chat.worktree : null;
    if (known && git.exists(known.path)) return ok(known);

    let made: ChatWorktree | null = null;
    if (known && (await git.branchExists(repo.path, known.branch))) {
      const back = await git.reattachAgentWorktree(repo.path, known);
      if (!back.ok) return back;
      made = known;
    } else {
      const branch = chatWorktreeBranch(chat.title, chat.id);
      const path = siblingWorktreePath(repo.path, repo.name, branch);
      const created = await git.createAgentWorktree(repo.path, { path, branch });
      if (!created.ok) return created;
      made = { path, branch, repoPath: repo.path };
    }
    if (chats.get(chat.id) !== chat) {
      // Deleted while the worktree was being made — take it with the chat.
      await git.removeAgentWorktree(repo.path, made).catch(() => undefined);
      return failure('That chat no longer exists.');
    }
    chat.worktree = made;
    await persist(chat);
    emitChat(chat.id);
    return ok(made);
  }

  async function runTurn(chat: Chat, history: ChatMessage[], user: ChatMessage, assistant: ChatMessage, handle: RunHandle): Promise<void> {
    let changeSet: ChatChangeSet | undefined;
    let error: string | undefined;
    let sessionId: string | undefined;
    let sessionCwd: string | undefined;
    let finalText: string | undefined;
    const startedAt = now();
    try {
      if (chat.engine === CHAT_ENGINE_OLLAMA) {
        const out = await runOllama(chat, history, user, assistant, handle);
        error = out.error;
      } else {
        const repo = await repoFor(chat);
        if (repo && chat.repoId && deps.mcpGate) {
          const held = await deps.mcpGate(chat.repoId).catch(() => []);
          if (held.length > 0) {
            error = `${held.length === 1 ? 'The MCP server' : 'The MCP servers'} ${held.map((name) => `“${name}”`).join(', ')} in ${repo.name} ${held.length === 1 ? 'is' : 'are'} not approved. Review and approve ${held.length === 1 ? 'it' : 'them'} in Agents ▸ Tools ▸ MCP servers, then send this again.`;
            return;
          }
        }
        let cwd: string;
        let baseTree: string | null = null;
        if (repo && chat.mode === 'edit') {
          const worktree = await ensureWorktree(chat, repo);
          if (!worktree.ok) {
            error = worktree.kind === 'error' ? worktree.message : 'Could not prepare a worktree for this chat.';
            return;
          }
          cwd = worktree.value.path;
          const base = await git.snapshotTree(cwd);
          if (!base.ok) {
            error = base.kind === 'error' ? base.message : 'Could not read the chat worktree.';
            return;
          }
          baseTree = base.value;
        } else if (repo) {
          const own = chat.worktree && chat.worktree.repoPath === repo.path && git.exists(chat.worktree.path) ? chat.worktree.path : null;
          cwd = own ?? repo.path;
        } else {
          cwd = join(deps.scratchRoot, chat.id);
          await mkdir(cwd, { recursive: true });
        }
        if (handle.cancelled) return;

        const out = await runAgent(chat, history, user, assistant, handle, cwd);
        error = out.error;
        sessionId = out.sessionId;
        sessionCwd = cwd;
        finalText = out.finalText;

        // Captured even after an error or a Stop: whatever the agent did is in
        // the worktree either way, and the next turn's baseline would hide it.
        if (baseTree !== null && chats.get(chat.id) === chat) {
          const captured = await git.captureChanges(cwd, baseTree);
          if (!captured.ok) {
            error = error ?? (captured.kind === 'error' ? captured.message : 'Could not read the changes.');
          } else if (captured.value.length > 0) {
            changeSet = buildChangeSet(newId(), now(), captured.value);
            await deps.store.savePatches(
              changeSet.id,
              Object.fromEntries(captured.value.map((f) => [f.path, f.patch])),
            );
          }
        }
      }
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
    } finally {
      closeThinking(assistant);
      assistant.finishedAt = now();
      auditTurn(chat, user, handle.cancelled ? 'cancelled' : error ? 'error' : 'done', startedAt, handle.redactions, handle.canary);
      if (changeSet) assistant.changeSet = changeSet;
      if (handle.cancelled) {
        assistant.status = 'cancelled';
      } else if (error) {
        assistant.status = 'error';
        assistant.error = error;
      } else {
        assistant.status = 'done';
        if (assistant.text.trim().length === 0 && finalText) assistant.text = finalText;
        if (assistant.text.trim().length === 0 && !changeSet) {
          assistant.status = 'error';
          assistant.error = 'The agent answered with nothing.';
        }
        if (sessionId && sessionCwd) chat.session = { engine: chat.engine, id: sessionId, cwd: sessionCwd };
      }
      // A chat deleted mid-turn (Delete cancels it) must stay deleted: persisting here
      // would write the file straight back.
      if (chats.get(chat.id) === chat) {
        chat.updatedAt = now();
        await persist(chat);
        deps.emit({ kind: 'message', chatId: chat.id, message: assistant });
      }
    }
  }

  /** One `chat-turn` record: engine, model, thread, and counts — never the text. */
  function auditTurn(chat: Chat, user: ChatMessage, status: 'done' | 'error' | 'cancelled', startedAt: number, redactions: readonly Redaction[], canary: boolean): void {
    if (!deps.audit) return;
    try {
      const attachments = user.attachments?.length ?? 0;
      deps.audit({
        kind: 'chat-turn',
        engine: chat.engine,
        ...(chat.model ? { model: chat.model } : {}),
        chatId: chat.id,
        mode: chat.mode,
        status,
        ms: Math.max(0, now() - startedAt),
        attachments,
        ...(attachments > 0 ? { provenance: { attachment: attachments } } : {}),
        redactions: redactionTotal(redactions),
        ...(canary ? { canary: true } : {}),
      });
    } catch {
      // Never into a turn.
    }
  }

  /** The vault's values, or none when the composer gave no source or it failed: the patterns still run. */
  async function secretsNow(): Promise<readonly OutboundSecret[]> {
    try {
      return (await deps.outboundSecrets?.()) ?? [];
    } catch {
      return [];
    }
  }

  /** Record what was scrubbed on the turn and on the user message, and tell the renderer so its chips appear. */
  function noteRedactions(chat: Chat, user: ChatMessage, handle: RunHandle, redactions: Redaction[], canary: boolean): void {
    // A later attempt (a replay after a failed resume) must not erase what an earlier one already sent scrubbed.
    handle.canary ||= canary;
    if (redactions.length === 0) return;
    handle.redactions = redactions;
    user.redactions = redactions;
    deps.emit({ kind: 'message', chatId: chat.id, message: user });
  }

  async function scrubPrompt(chat: Chat, user: ChatMessage, handle: RunHandle, prompt: string): Promise<string> {
    const result = redactOutbound(prompt, await secretsNow());
    noteRedactions(chat, user, handle, result.redactions, result.canary);
    return result.text;
  }

  async function scrubMessages<M extends { content: string }>(chat: Chat, user: ChatMessage, handle: RunHandle, messages: M[]): Promise<M[]> {
    const result = redactOutboundMessages(messages, await secretsNow());
    noteRedactions(chat, user, handle, result.redactions, result.canary);
    return result.messages;
  }

  async function runOllama(chat: Chat, history: ChatMessage[], user: ChatMessage, assistant: ChatMessage, handle: RunHandle): Promise<TurnResult> {
    if (!deps.ollamaStream) return { error: 'Ollama is not available.' };
    if (!chat.model) return { error: 'Pick an Ollama model for this chat first.' };
    try {
      await deps.ollamaStream({
        model: chat.model,
        messages: await scrubMessages(chat, user, handle, buildOllamaMessages(history, user)),
        signal: handle.controller.signal,
        onDelta: (text) => pushDelta(chat, assistant, text),
        onThinking: (text) => pushThinking(chat, assistant, text),
        onUsage: (usage) => pushUsage(chat, assistant, usage),
      });
      return {};
    } catch (caught) {
      if (handle.cancelled) return {};
      const message = caught instanceof Error ? caught.message : String(caught);
      return { error: /fetch failed|ECONNREFUSED/i.test(message) ? 'Could not reach Ollama. Is it running?' : message };
    }
  }

  async function runAgent(
    chat: Chat,
    history: ChatMessage[],
    user: ChatMessage,
    assistant: ChatMessage,
    handle: RunHandle,
    cwd: string,
  ): Promise<TurnResult> {
    const roster = await deps.agents();
    let agent = roster.find((a) => a.id === chat.engine);
    // A custom agent's base can have moved since the chat was made, so its stored engine may be off the roster.
    if (!agent && !chat.agentProfileId) return { error: `${chat.engine} is not on the agent roster.` };
    if (!agent) agent = roster[0];
    if (!agent) return { error: `${chat.engine} is not on the agent roster.` };
    // A deleted custom agent falls back to its base CLI, and the thread says so (Phase 154 follow-up).
    let profileId = chat.agentProfileId ?? null;
    const baseLabel = agent.label;
    const engineLabel = roster.find((a) => a.id === chat.engine)?.label ?? chat.engine;

    const resumable = chat.session && chat.session.engine === chat.engine && chat.session.cwd === cwd ? chat.session.id : null;
    // Resume first; if that attempt dies before saying anything, try once more with a replay.
    const attempts: (string | null)[] = resumable ? [resumable, null] : [null];

    let last: TurnResult = {};
    for (let sessionId of attempts) {
      let profileRun: Extract<ChatProfileRun, { kind: 'ready' }> | null = null;
      if (profileId !== null) {
        if (!deps.profileRun) return { error: CUSTOM_AGENTS_NEED_STUDIO };
        let prepared: ChatProfileRun;
        try {
          prepared = await deps.profileRun(profileId, cwd);
        } catch (caught) {
          prepared = { kind: 'error', message: `Could not get that custom agent ready: ${caught instanceof Error ? caught.message : String(caught)}` };
        }
        if (prepared.kind === 'error') return { error: prepared.message };
        if (prepared.kind === 'missing') {
          if (!roster.some((a) => a.id === chat.engine)) return { error: `${chat.engine} is not on the agent roster.` };
          agent = roster.find((a) => a.id === chat.engine) ?? agent;
          // Run as the base CLI from here on, and forget the agent so the picker shows what actually ran.
          profileId = null;
          delete chat.agentProfileId;
          chat.session = null;
          pushActivity(chat, assistant, `The custom agent was deleted, so this ran as ${baseLabel}.`);
          await persist(chat);
          emitChat(chat.id);
        } else {
          profileRun = prepared;
          agent = prepared.agent;
          // The agent's base CLI changed since this chat began (or its old one is gone). The chat follows the
          // agent's new base: the old CLI's session cannot resume on another CLI, so the thread starts one
          // afresh from its history, and the chat's engine is updated so the picker and the next turn agree.
          if (agent.id !== chat.engine) {
            const was = engineLabel;
            chat.engine = agent.id;
            chat.model = null;
            chat.session = null;
            sessionId = null;
            pushActivity(chat, assistant, `${prepared.name} now runs on ${agent.label} (it was ${was}), so this turn started a fresh session.`);
            await persist(chat);
            emitChat(chat.id);
          }
        }
      }
      const releaseProfile = (): Promise<void> => (profileRun ? profileRun.release().catch(() => {}) : Promise.resolve());
      const turnPrompt = buildTurnPrompt({ history, message: user, resumed: sessionId !== null });
      const prompt = await scrubPrompt(
        chat,
        user,
        handle,
        profileRun?.promptPrefix ? `${profileRun.promptPrefix}\n\n---\n\n${turnPrompt}` : turnPrompt,
      );
      // The custom agent's own model applies, so the chat's pin is not also passed.
      const built = buildInvocation({ agent, prompt, mode: chat.mode, model: profileRun ? null : chat.model, sessionId });
      if (!built) {
        await releaseProfile();
        return { error: `${agent.label} has no headless mode, so it cannot back a chat.` };
      }
      // Its model, private MCP socket and prompt file go ahead of the prompt, the last word of every invocation.
      const invocation =
        profileRun && profileRun.extraArgs.length > 0
          ? { ...built, args: [...built.args.slice(0, -1), ...profileRun.extraArgs, ...built.args.slice(-1)] }
          : built;

      const textBefore = assistant.text.length;
      let result: TurnResult = {};
      const sink: ProcessSink<null> = {
        push: (chunk) => {
          // Runs of reply text, and runs of thinking, go out as one event each per chunk.
          let pending = '';
          let pendingKind: 'delta' | 'thinking' = 'delta';
          const flush = () => {
            if (!pending) return;
            if (pendingKind === 'delta') pushDelta(chat, assistant, pending);
            else pushThinking(chat, assistant, pending);
            pending = '';
          };
          for (const event of invocation.parser.push(chunk)) {
            if (event.type === 'delta' || event.type === 'thinking') {
              if (pendingKind !== event.type) flush();
              pendingKind = event.type;
              pending += event.text;
            } else {
              flush();
              result = absorb(chat, assistant, event, result);
            }
          }
          flush();
        },
        finish: () => {
          for (const event of invocation.parser.finish()) {
            if (event.type === 'delta') pushDelta(chat, assistant, event.text);
            else result = absorb(chat, assistant, event, result);
          }
          return { ok: true, data: null };
        },
      };

      const engineEnv = (await deps.engineEnv?.(agent.id).catch(() => ({}))) ?? {};
      let outcome: Awaited<ReturnType<typeof runProcess<null>>>;
      try {
        outcome = await runProcess<null>(agent.command, invocation.args, cwd, {
          sink,
          ...(Object.keys(engineEnv).length > 0 ? { env: engineEnv } : {}),
          timeoutMs: deps.timeoutMs ?? CHAT_TURN_TIMEOUT_MS,
          ...(deps.spawn ? { spawn: deps.spawn } : {}),
          onSpawned: (spawned) => {
            handle.kill = spawned.kill;
            profileRun?.attach?.(spawned);
            // A Stop that landed between "worktree ready" and "process started".
            if (handle.cancelled) spawned.kill();
          },
        });

      } finally {
        await releaseProfile();
      }
      if (handle.cancelled) return {};
      // #1718: a turn the agent breaker stopped names the limit, and is not replayed.
      const stopped = profileRun?.stopReason?.() ?? null;
      if (stopped) return { ...result, error: stopped };
      if (!outcome.ok) {
        result = {
          ...result,
          error:
            outcome.reason === 'timed-out'
              ? 'That took too long, so it was stopped.'
              : outcome.reason === 'not-installed'
                ? `Could not run ${agent.label}. ${outcome.hint}`
                : outcome.hint,
        };
      } else if (outcome.exitCode !== 0 && result.error === undefined) {
        const said = outcome.stderr.split('\n').map((l) => l.trim()).find((l) => l.length > 0);
        result = { ...result, error: `${agent.label} exited with an error${said ? `: ${oneLine(said, 160)}` : '.'}` };
      }

      last = result;
      const saidNothing = assistant.text.length === textBefore && (result.finalText ?? '').length === 0;
      if (result.error !== undefined && sessionId !== null && saidNothing) {
        // The session is gone (cleaned up, other machine, CLI upgrade) — clear the failure and replay.
        continue;
      }
      return result;
    }
    return last;
  }

  /** Fold one non-delta parser event into the turn's result. */
  function absorb(chat: Chat, assistant: ChatMessage, event: ParsedEvent, result: TurnResult): TurnResult {
    switch (event.type) {
      case 'activity':
        pushActivity(chat, assistant, event.line);
        return result;
      case 'session':
        return { ...result, sessionId: event.id };
      case 'thinking':
        pushThinking(chat, assistant, event.text);
        return result;
      case 'usage':
        pushUsage(chat, assistant, event.usage);
        return result;
      case 'model':
        // The pin is what was asked for; the CLI's own output is what answered. A difference is marked on
        // the turn (the settled message carries it), never silently shown as the pin.
        if (chat.model && !reportedModelMatches(chat.engine, chat.model as LoopModel, event.model)) {
          assistant.reportedModel = event.model;
        } else {
          delete assistant.reportedModel;
        }
        return result;
      case 'result':
        return {
          ...result,
          ...(event.error !== undefined ? { error: event.error } : {}),
          ...(event.text !== undefined ? { finalText: event.text } : {}),
        };
      default:
        return result;
    }
  }

  // --- change sets ------------------------------------------------------------------

  function buildChangeSet(
    id: string,
    createdAt: number,
    captured: readonly {
      path: string;
      oldPath: string | null;
      change: ChatChangedFile['change'];
      binary: boolean;
      insertions: number;
      deletions: number;
      patch?: string | undefined;
      hunks: { header: string; insertions: number; deletions: number; text: string }[];
    }[],
  ): ChatChangeSet {
    const concerns = new Map(patchConcerns(captured).map((c) => [c.path, c.reason]));
    const files: ChatChangedFile[] = captured.map((f) => {
      const policyReason = concerns.get(f.path);
      const base = {
        path: f.path,
        oldPath: f.oldPath,
        change: f.change,
        binary: f.binary,
        insertions: f.insertions,
        deletions: f.deletions,
        preview: previewLines(f),
        hunks: f.hunks.map((h) => ({ header: h.header, insertions: h.insertions, deletions: h.deletions, status: 'pending' as const })),
        fileStatus: 'pending' as const,
        ...(policyReason ? { policyReason } : {}),
      };
      return { ...base, status: deriveFileStatus(base) };
    });
    return { id, createdAt, files, status: deriveChangeSetStatus(files) };
  }

  const findChangeSet = (chat: Chat, changeSetId: string): { message: ChatMessage; changeSet: ChatChangeSet } | null => {
    for (const message of chat.messages) {
      if (message.changeSet?.id === changeSetId) return { message, changeSet: message.changeSet };
    }
    return null;
  };

  async function changeDiffs(chatId: string, changeSetId: string): Promise<GitOpResult<{ files: { path: string; diff: FileDiff }[] }>> {
    await ensureLoaded();
    const chat = chats.get(chatId);
    if (!chat) return failure('That chat no longer exists.');
    const found = findChangeSet(chat, changeSetId);
    if (!found) return failure('Those changes are no longer in the chat.');
    const patches = await deps.store.loadPatches(changeSetId);
    if (!patches) return failure('The stored changes could not be read.');
    const files = found.changeSet.files.flatMap((file) => {
      const patch = patches[file.path];
      if (patch === undefined) return [];
      return [{ path: file.path, diff: parseUnifiedDiff(patch, { contextLines: 3, fallbackPath: file.path, maxLines: 50_000 }) }];
    });
    return ok({ files });
  }

  async function resolveChanges(req: {
    chatId: string;
    changeSetId: string;
    decisions: ChatChangeDecision[];
  }): Promise<GitOpResult<{ changeSet: ChatChangeSet }>> {
    await ensureLoaded();
    const chat = chats.get(req.chatId);
    if (!chat) return failure('That chat no longer exists.');
    const found = findChangeSet(chat, req.changeSetId);
    if (!found) return failure('Those changes are no longer in the chat.');
    const repo = await repoFor(chat);
    if (!repo) return failure('The repository for this chat is not open, so the changes cannot be applied.');
    const patches = await deps.store.loadPatches(req.changeSetId);
    if (!patches) return failure('The stored changes could not be read.');

    // One decision per path: the first wins, so a double-click cannot apply twice.
    const seen = new Set<string>();
    const decisions = req.decisions.filter((d) => (seen.has(d.path) ? false : (seen.add(d.path), true)));

    const toApply: { path: string; patch: string }[] = [];
    const settled: { path: string; ok: true }[] = [];
    for (const decision of decisions) {
      const file = found.changeSet.files.find((f) => f.path === decision.path);
      if (!file) continue;
      if (decision.action === 'reject') {
        settled.push({ path: file.path, ok: true });
        continue;
      }
      const stored = patches[file.path];
      if (stored === undefined) {
        settled.push({ path: file.path, ok: true });
        continue;
      }
      const { header, hunks } = splitFilePatch(stored);
      if (file.hunks.length === 0) {
        // Binary / mode-only: all or nothing, and only if nobody decided it yet.
        if (file.fileStatus === 'pending') toApply.push({ path: file.path, patch: stored });
        else settled.push({ path: file.path, ok: true });
        continue;
      }
      const named = decision.hunks === undefined ? null : new Set(decision.hunks);
      const chosen = file.hunks.flatMap((h, i) => (h.status === 'pending' && (named === null || named.has(i)) && hunks[i] !== undefined ? [i] : []));
      if (chosen.length === 0) settled.push({ path: file.path, ok: true });
      else toApply.push({ path: file.path, patch: buildFilePatch(header, chosen.map((i) => hunks[i]!)) });
    }

    const applied = toApply.length > 0 ? await git.applyFilePatches(repo.path, toApply) : [];
    const next = reduceChangeSet(found.changeSet, decisions, [...settled, ...applied]);
    found.message.changeSet = next;
    chat.updatedAt = now();
    await persist(chat);
    deps.emit({ kind: 'message', chatId: chat.id, message: found.message });
    emitChat(chat.id);

    const failed = applied.filter((o) => !o.ok).map((o) => o.path);
    if (failed.length > 0) return { ok: false, kind: 'conflict', files: failed, op: 'change-apply' };
    return ok({ changeSet: next });
  }

  /** Stop everything — app quit. */
  async function shutdown(): Promise<void> {
    for (const handle of running.values()) cancelHandle(handle);
    for (const [id, timer] of saveTimers) {
      clearTimeout(timer);
      saveTimers.delete(id);
      const chat = chats.get(id);
      if (chat) await deps.store.save(chat);
    }
    await rm(deps.sandboxRoot, { recursive: true, force: true }).catch(() => undefined);
  }

  /** Test seam: resolves once no turn is running. */
  async function idle(): Promise<void> {
    while (running.size > 0) await new Promise((resolve) => setTimeout(resolve, 5));
  }

  const isRunning = (chatId: string): boolean => running.has(chatId) || starting.has(chatId);

  return { list, get, create, update, remove, send, cancel, isRunning, changeDiffs, resolveChanges, shutdown, idle };
}
