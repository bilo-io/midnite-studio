import {
  LOOP_MODELS,
  loopModelArgs,
  OLLAMA_DEFAULT_BASE_URL,
  resolveAgentLaunch,
  type ForgeIssueRef,
  type ForgeProjectItem,
  type LoopModel,
} from '@midnite/studio-shared';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { LuCircleStop, LuPencil, LuPlay, LuSquareTerminal, LuX, LuZap } from 'react-icons/lu';

import { useDialogs } from '../../../components/dialog-host';
import { IconSelect, type IconSelectOption } from '../../../components/select/icon-select';
import { resolveAgentIcon } from '../../../components/icons';
import { useToastStore } from '../../../store/toast-store';
import { useUiStore } from '../../../store/ui-store';
import { segment } from '../../commit/linkify';
import { ExternalLink } from '../../markdown/external-link';
import {
  agentInvocationArgs,
  shellQuote,
  startAgent,
  toAgentPrompt,
} from '../../terminal/start-agent';
import { revealSession } from '../../terminal/reveal-session';
import {
  findAnyCardSession,
  findCardSession,
  sessionPhase,
  useTerminalStore,
} from '../../terminal/terminal-store';
import { useAgents } from '../../terminal/use-agents';
import {
  launchOverrideFor,
  ollamaModelFromOption,
  useOllamaLaunchFit,
  useOllamaLaunchOptions,
} from '@midnite/studio-feature-models/renderer';
import { composeCardPrompt, CONCURRENT_CARD_SESSION_SOFT_LIMIT, countLiveCardSessions } from '@midnite/studio-feature-tasks/renderer/state';

/**
 * `LOOP_MODELS` is Claude-only today — see `loopModelArgs`'s own comment:
 * handing `--model` to `codex exec` or `agy -p` fails the invocation outright
 * rather than degrading. So every other agent gets a select disabled down to
 * the one neutral option, not a guessed flag.
 */
const MODEL_OPTIONS: IconSelectOption[] = LOOP_MODELS.map((model) => ({ id: model.id, label: model.label }));

/**
 * Layered violet / blue / pink glow for the Start button on hover, matching
 * `GameRunnerToolbar`'s Run button and `.gradient-border` in `styles.css`.
 */
const START_GLOW_HOVER =
  'hover:shadow-[0_0_0_1px_rgba(139,92,246,0.35),0_0_14px_-2px_rgba(59,130,246,0.55),0_0_26px_-4px_rgba(236,72,153,0.5)]';

/**
 * Renders description text with `http://` / `https://` URLs turned into
 * clickable `ExternalLink`s. Every non-URL segment (including unsafe schemes
 * like `javascript:`) stays plain text.
 */
function LinkifiedDescription({ text }: { text: string }) {
  const segments = useMemo(() => segment(text), [text]);
  return (
    <>
      {segments.map((seg, index) =>
        seg.kind === 'url' ? (
          <span
            key={index}
            onClick={(event) => event.stopPropagation()}
            onAuxClick={(event) => event.stopPropagation()}
          >
            <ExternalLink href={seg.href} className="break-all">
              {seg.value}
            </ExternalLink>
          </span>
        ) : (
          <span key={index}>{seg.value}</span>
        ),
      )}
    </>
  );
}

/**
 * A card's agent launcher (Phase 41 Theme G): pick an agent, review and edit
 * the composed prompt, see the exact shell command Start will type, then
 * type-but-don't-send it into a fresh `kanban`-surface session bound to this
 * card via `taskRef` — Theme H's reconciliation is what finds it again after
 * a reload.
 *
 * **One live session per card, enforced by hiding the form rather than
 * disabling it.** The phase doc's own rule: a card already running shows
 * Stop, never a second Start. Reads its own session off the store via
 * `findCardSession`/`findAnyCardSession` (Theme F's own lookups) rather than
 * taking one as a prop — Theme F's `useCardStatus` already established that
 * a card never keeps its own copy of "which session am I". There is no
 * inline transcript here — that is Theme E, not in this batch — so a
 * running card shows its status and a Stop, and the main terminal panel is
 * the only place to watch it work once Theme H re-homes it.
 *
 * **A session outlives its agent (Phase 50 Theme A).** The Start form stays
 * hidden for an ended or asleep session too, not just a live one — `anySession`
 * gates it, not `isLive` — because the binding is exactly what
 * `findAnyCardSession` would otherwise still resolve to on a second Start,
 * hiding the freshly-launched session behind the stale one forever (both
 * would carry the same `taskRef`, and `.find()` returns whichever is first).
 * Dismiss is the one way past that: it clears the binding via
 * `dismissCardSession`, the same drop-to-`'main'` transition Theme H's
 * automatic `rehomeSession` already performs, so a still-live session is
 * never the one Dismiss is offered for — Stop is.
 *
 * **Launch and run, opt-in (Phase 50 Theme B).** A second button beside
 * Start, revealed only behind `Settings ▸ Projects`'s toggle (default off).
 * The setting removes a step, not the look-before-you-leap: pressing it
 * still opens a confirm naming the exact composed command before
 * `startAgent({ ..., autoSend: true })` ever runs — a kanban prompt is
 * composed from remote GitHub text, unlike a FAB loop's fixed,
 * user-authored one, and that argument is exactly what the confirm carries
 * regardless of the setting.
 */
export function CardComposer({
  projectId,
  repoId,
  worktreePath,
  item,
  blockers,
  taskContent,
}: {
  projectId: string;
  repoId: string;
  worktreePath: string;
  item: ForgeProjectItem;
  /**
   * The item's still-unmet `api`/`field`-sourced blockers (Phase 75 Theme G)
   * — `undefined` on every call site but the dependency graph's, so board
   * mode compiles and behaves exactly as before. A `body`-sourced blocker
   * never appears here even when the graph knows about one: that layer is
   * the app's own inference from prose, the likeliest of the three to be
   * wrong, and a wrong parse must never lock a user out of their own card.
   */
  blockers?: readonly ForgeIssueRef[];
  /** Optional task fields and assignees rendered above the description in the Task tab. */
  taskContent?: ReactNode;
}) {
  const { agents } = useAgents();
  const sessions = useTerminalStore((s) => s.sessions);
  const states = useTerminalStore((s) => s.states);
  const addToast = useToastStore((s) => s.addToast);
  const launchAndRunEnabled = useUiStore((s) => s.launchAndRunEnabled);
  const dialogs = useDialogs();

  const taskRef = useMemo(() => ({ projectId, itemId: item.id }), [projectId, item.id]);
  const liveSession = findCardSession(sessions, states, taskRef);
  const anySession = findAnyCardSession(sessions, taskRef);
  const isLive = liveSession !== undefined;
  const phase = anySession ? sessionPhase(anySession, states[anySession.id]) : null;

  // The gate the phase doc argues for made enforceable: `blockers` already
  // excludes anything `body`-sourced or already met, so its mere presence is
  // "disable Start" — no further filtering here. The `title` names the
  // blockers themselves (`Blocked by #199, #204`), never a count, since the
  // numbers are the actionable part and the graph already knows them.
  const isBlocked = (blockers?.length ?? 0) > 0;
  const blockedTitle = isBlocked
    ? `Blocked by ${blockers!.map((ref) => (ref.repo ? `${ref.repo}#${ref.number}` : `#${ref.number}`)).join(', ')}`
    : undefined;

  /*
    Defaulting per repo (the phase doc's own words) reads off this repo's
    most recent agent launch rather than a second persisted setting — no new
    store field, and it tracks whatever the user actually used last without
    a separate "set the default" control to maintain. Read once, as
    `useState`'s initial value: this component remounts per open card (see
    `board-view.tsx`'s `key={item.id}`), so re-deriving on every keystroke
    would fight the user's own agent choice.
  */
  const [agentId, setAgentId] = useState(() => {
    const mostRecent = sessions
      .filter((s) => s.repoId === repoId && s.kind === 'agent' && s.agentId !== undefined)
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    return mostRecent?.agentId ?? agents[0]?.id ?? '';
  });
  const [prompt, setPrompt] = useState(() => composeCardPrompt(item, worktreePath));
  const [editingPrompt, setEditingPrompt] = useState(false);
  /** A `LoopModel` token, or an `ollama:<name>` pick (Phase 96 Theme I). */
  const [model, setModel] = useState<string>('default');
  const [tab, setTab] = useState<'task' | 'agent'>('task');
  const isStartDisabled = agentId === '' || isBlocked;

  // A model chosen for one agent means nothing for another — `loopModelArgs`
  // is Claude-only and an Ollama pick is per-agent-capability, so switching
  // agent drops back to the neutral choice.
  useEffect(() => {
    setModel('default');
  }, [agentId]);

  const skillExecutionMode = useUiStore((s) => s.skillExecutionMode);
  const ollamaModel = ollamaModelFromOption(model);
  const ollamaOptions = useOllamaLaunchOptions(agentId);
  const ollamaFit = useOllamaLaunchFit(model);
  const modelOptions = useMemo(
    () => [...(agentId === 'claude' ? MODEL_OPTIONS : MODEL_OPTIONS.slice(0, 1)), ...ollamaOptions],
    [agentId, ollamaOptions],
  );
  const modelArgs = useMemo(
    () => (ollamaModel ? [] : loopModelArgs(agentId, model as LoopModel)),
    [agentId, model, ollamaModel],
  );

  const commandPreview = useMemo(() => {
    const agent = agents.find((a) => a.id === agentId);
    if (!agent) return '';
    // An Ollama pick previews the recipe's own words (e.g. `ollama launch cline …`).
    const launch = ollamaModel
      ? resolveAgentLaunch(agent, { backend: 'ollama', model: ollamaModel }, OLLAMA_DEFAULT_BASE_URL)
      : null;
    return [
      launch?.command ?? agent.command,
      ...(launch?.argsBefore ?? []),
      ...modelArgs,
      ...agentInvocationArgs(agentId, skillExecutionMode),
      shellQuote(toAgentPrompt(prompt, agentId)),
    ].join(' ');
  }, [agents, agentId, modelArgs, ollamaModel, prompt, skillExecutionMode]);

  /**
   * Shared by Start (`autoSend: false`) and Launch and run (`true`, Theme B)
   * — everything about the launch is identical except whether the composed
   * prompt is typed or sent, so this is the one place either path funnels
   * through rather than two copies drifting apart.
   */
  function launch(autoSend: boolean) {
    const agent = agents.find((a) => a.id === agentId);
    if (!agent) return;

    /*
      Soft warning, not a block (Phase 50 Theme A): the 6th concurrently-live
      card session on this board gets a heads-up here, before the mutation
      below — a client-side quota that refused the launch outright is
      exactly what the phase doc's own recommendation argues against.
    */
    if (countLiveCardSessions(sessions, states, projectId) >= CONCURRENT_CARD_SESSION_SOFT_LIMIT) {
      addToast({
        status: 'warning',
        message: `${CONCURRENT_CARD_SESSION_SOFT_LIMIT}+ agents already running on this board — that's a lot to keep track of.`,
      });
    }

    startAgent({
      repoId,
      cwd: worktreePath,
      title: item.content.title,
      prompt,
      agentId: agent.id,
      command: agent.command,
      surface: 'kanban',
      taskRef,
      extraArgs: modelArgs,
      modelOverride: launchOverrideFor(model),
      autoSend,
    });
  }

  function handleStart() {
    launch(false);
  }

  function handleLaunchAndRun() {
    dialogs.confirm({
      title: 'Launch and run?',
      body: commandPreview,
      confirmLabel: 'Launch and run',
      onConfirm: () => launch(true),
    });
  }

  function handleStop() {
    if (liveSession) useTerminalStore.getState().sleepSession(liveSession.id);
  }

  function handleDismiss() {
    useTerminalStore.getState().dismissCardSession(taskRef);
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col" data-testid="card-composer">
      <div
        role="tablist"
        aria-label="Card composer tabs"
        className="flex shrink-0 border-b border-border px-3"
      >
        <button
          type="button"
          role="tab"
          id="tab-task"
          aria-label="Task tab"
          aria-selected={tab === 'task'}
          aria-controls="panel-task"
          onClick={() => setTab('task')}
          className={`-mb-px border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
            tab === 'task'
              ? 'border-primary text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          Task
        </button>
        <button
          type="button"
          role="tab"
          id="tab-agent"
          aria-label="Agent tab"
          aria-selected={tab === 'agent'}
          aria-controls="panel-agent"
          onClick={() => setTab('agent')}
          className={`-mb-px border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
            tab === 'agent'
              ? 'border-primary text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          Agent
        </button>
      </div>

      <div
        role="tabpanel"
        id="panel-task"
        className={`min-h-0 flex-1 overflow-y-auto p-3 flex flex-col gap-3 ${tab === 'task' ? 'flex' : 'hidden'}`}
      >
        {taskContent}
        <div className="flex flex-1 min-h-0 flex-col">
          <div className="mb-1 flex items-center justify-between gap-2">
            <label htmlFor="card-prompt-input" className="text-[11px] font-medium text-muted-foreground">
              Description
            </label>
            {editingPrompt ? (
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setEditingPrompt(false)}
                className="rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                Done
              </button>
            ) : (
              <button
                type="button"
                aria-label="Edit description"
                onClick={() => setEditingPrompt(true)}
                className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <LuPencil aria-hidden className="h-2.5 w-2.5" />
                Edit
              </button>
            )}
          </div>
          {editingPrompt ? (
            <textarea
              id="card-prompt-input"
              aria-label="Prompt"
              autoFocus
              value={prompt}
              spellCheck={false}
              rows={10}
              onChange={(event) => setPrompt(event.target.value)}
              onBlur={() => setEditingPrompt(false)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' || (event.key === 'Enter' && (event.metaKey || event.ctrlKey))) {
                  event.preventDefault();
                  setEditingPrompt(false);
                }
              }}
              className="min-h-[14rem] flex-1 w-full resize-y rounded border border-border bg-background px-2 py-1.5 text-[11px] leading-relaxed outline-none"
            />
          ) : (
            <div
              data-testid="card-description-view"
              onClick={() => setEditingPrompt(true)}
              className="min-h-[14rem] flex-1 w-full cursor-text overflow-y-auto whitespace-pre-wrap break-words rounded border border-border bg-background px-2 py-1.5 text-[11px] leading-relaxed transition-colors hover:border-border/80"
            >
              {prompt.length > 0 ? (
                <LinkifiedDescription text={prompt} />
              ) : (
                <span className="text-muted-foreground">Add a description…</span>
              )}
            </div>
          )}
        </div>
      </div>

      <div
        role="tabpanel"
        id="panel-agent"
        className={`min-h-0 flex-1 overflow-y-auto p-3 flex flex-col gap-3 ${tab === 'agent' ? 'flex' : 'hidden'}`}
      >
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="mb-1 text-[10px] font-medium text-muted-foreground">Agent</p>
            <IconSelect
              ariaLabel="Agent"
              options={agents.map((agent) => ({
                id: agent.id,
                label: agent.label,
                icon: resolveAgentIcon(agent),
                iconColor: agent.accent,
              }))}
              value={agentId}
              onChange={setAgentId}
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="mb-1 text-[10px] font-medium text-muted-foreground">Model</p>
            <IconSelect
              ariaLabel="Model"
              options={modelOptions}
              value={model}
              onChange={setModel}
              isDisabled={modelOptions.length <= 1}
            />
            {ollamaFit && !ollamaFit.fit ? (
              <p
                title={ollamaFit.reasons.join('; ')}
                className="mt-1 text-[10px] font-medium text-amber-600 dark:text-amber-400"
              >
                ⚠ not agent-ready
              </p>
            ) : null}
          </div>
        </div>
        <div>
          <p className="mb-1 text-[10px] font-medium text-muted-foreground">Command</p>
          <p
            title={commandPreview}
            data-testid="card-command-preview"
            className="truncate rounded border border-border/50 bg-muted/20 px-2 py-1 font-mono text-[10px] text-muted-foreground"
          >
            {commandPreview}
          </p>
        </div>
      </div>

      <div className="shrink-0 border-t border-border/50 px-3 py-2.5">
        {anySession ? (
          <p className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>{phase === 'live' ? 'Running' : phase === 'asleep' ? 'Asleep' : 'Ended'}</span>
            <span className="flex items-center gap-2.5">
              {/*
                Where the session actually is. Offered for an ENDED or asleep
                session too, not just a live one: the panel keeps the pane and
                its scrollback either way, and "what did it do before it
                stopped" is the commoner question of the two.
              */}
              <button
                type="button"
                onClick={() => revealSession(anySession.id)}
                data-testid="composer-reveal-terminal"
                className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
              >
                <LuSquareTerminal aria-hidden className="h-3 w-3" />
                Terminal
              </button>
              {isLive ? (
                <button
                  type="button"
                  onClick={handleStop}
                  data-testid="card-stop"
                  className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  <LuCircleStop aria-hidden className="h-3 w-3" />
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleDismiss}
                  data-testid="card-dismiss"
                  className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  <LuX aria-hidden className="h-3 w-3" />
                  Dismiss
                </button>
              )}
            </span>
          </p>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleStart}
              disabled={isStartDisabled}
              title={blockedTitle}
              data-testid="card-start"
              className={`flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium text-foreground motion-safe:transition-shadow disabled:cursor-not-allowed disabled:opacity-50 ${
                isStartDisabled
                  ? 'border border-border'
                  : `gradient-border gradient-border--always gradient-border--hover ${START_GLOW_HOVER}`
              }`}
            >
              <LuPlay aria-hidden className="h-3.5 w-3.5" />
              Start
            </button>
            {launchAndRunEnabled ? (
              <button
                type="button"
                onClick={handleLaunchAndRun}
                disabled={agentId === '' || isBlocked}
                data-testid="card-launch-and-run"
                title={
                  blockedTitle ?? 'Confirms the exact command, then sends it — no typed-but-not-sent step.'
                }
                className="flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md border border-border px-2.5 text-[11px] font-medium text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
              >
                <LuZap aria-hidden className="h-3.5 w-3.5" />
                Launch and run
              </button>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}
