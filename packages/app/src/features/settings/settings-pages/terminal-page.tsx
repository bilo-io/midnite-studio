import { BrandSlider } from '@midnite/studio-frame';
import type { AgentDefinition, SessionActivity, TerminalSession } from '@midnite/studio-shared';
import { SettingsAccordion } from '../settings-section';
import { LuActivity, LuBot, LuMonitor, LuSquareTerminal, LuTimer, LuType } from 'react-icons/lu';

import {
  isAgentRow,
  resolveSessionAgentId,
  sessionLabel,
  sessionPhase,
  useTerminalStore,
  type ConnectionState,
} from '../../terminal/terminal-store';
import {
  DEFAULT_TERMINAL_FONT_FAMILY,
  DEFAULT_TERMINAL_FONT_SIZE,
  DEFAULT_TERMINAL_LINE_HEIGHT,
  TERMINAL_FONT_SIZE_MAX,
  TERMINAL_FONT_SIZE_MIN,
  TERMINAL_LINE_HEIGHT_MAX,
  TERMINAL_LINE_HEIGHT_MIN,
} from '../../terminal/terminal-font';
import { useNow } from '../../../lib/use-now';
import { useAgents } from '../../terminal/use-agents';
import { useUiStore, type TerminalSidebarSide } from '../../../store/ui-store';
import { useXtermBudget, type XtermRenderer } from '../../terminal/xterm-budget';
import { Choice, Field, TextField } from './controls';

/** One row of the live readout below — a session, what it's doing, when last. */
export type ActivityRow = {
  sessionId: string;
  name: string;
  /**
   * `'no detector'` means the running agent has no marker set at all — a
   * fact about the AGENT, distinct from `'unknown'`, which means it has one
   * that simply has not spoken yet.
   */
  activity: SessionActivity | 'unknown' | 'no detector';
  /** `null` when nothing has ever been detected for this session. */
  lastSeenSecondsAgo: number | null;
};

/**
 * Every live agent session, its current guess, and how long ago that guess
 * last changed — pure, so the table around it is the only untested half.
 *
 * Ordered the same as the session list itself (session order, not
 * most-recently-active-first): the readout should not reorder itself while
 * someone is looking at it, and the session list is the mental model a user
 * already has for "which one is that".
 */
export function activityRows(
  sessions: readonly TerminalSession[],
  states: Record<string, ConnectionState | undefined>,
  activity: Record<string, SessionActivity>,
  activityAt: Record<string, number>,
  liveAgentId: Record<string, string | null>,
  agents: readonly AgentDefinition[],
  now: number,
): ActivityRow[] {
  const withDetector = new Set(
    agents.filter((a) => a.activity !== undefined).map((a) => a.id),
  );

  return sessions
    .filter((s) => isAgentRow(s, liveAgentId) && sessionPhase(s, states[s.id]) === 'live')
    .map((s) => {
      const agentId = resolveSessionAgentId(s, liveAgentId);
      const hasDetector = agentId !== undefined && withDetector.has(agentId);
      const at = activityAt[s.id];
      return {
        sessionId: s.id,
        name: sessionLabel(s, undefined, agents.find((a) => a.id === agentId)?.label),
        activity: hasDetector ? (activity[s.id] ?? 'unknown') : 'no detector',
        lastSeenSecondsAgo: at === undefined ? null : Math.max(0, Math.round((now - at) / 1000)),
      };
    });
}

/** One row of the renderer readout below — a live session and what it's actually drawing with. */
export type RendererRow = {
  sessionId: string;
  name: string;
  /** `'unmounted'` means no `TerminalView` has reported in for this session yet. */
  renderer: XtermRenderer | 'unmounted';
};

/**
 * Every live session and which renderer it actually landed on (Phase 51
 * Theme C) — pure, so the accordion around it is the only untested half.
 *
 * Every live session, not just agent rows: a plain shell's pane can fall to
 * the DOM renderer exactly as an agent's can, and the bug this answers
 * ("nothing ever said this pane is on the DOM renderer") was invisible for
 * both kinds alike.
 */
export function rendererRows(
  sessions: readonly TerminalSession[],
  states: Record<string, ConnectionState | undefined>,
  renderers: Record<string, XtermRenderer>,
  agents: readonly AgentDefinition[],
): RendererRow[] {
  return sessions
    .filter((s) => sessionPhase(s, states[s.id]) === 'live')
    .map((s) => ({
      sessionId: s.id,
      name: sessionLabel(
        s,
        undefined,
        s.kind === 'agent' ? agents.find((a) => a.id === s.agentId)?.label : undefined,
      ),
      renderer: renderers[s.id] ?? 'unmounted',
    }));
}

/**
 * A one-second re-render tick, and nothing else — `activityRows` stays a pure
 * function of `(…, now)`, so this is the only thing on the page that owns a
 * timer. What the doc's own manual check asks for: "last seen Ns ago" that is
 * actually ticking, not frozen at the moment the panel was opened.
 */
function useNowTick(): number {
  return useNow().getTime();
}

/**
 * Terminal preferences — the knobs that exist today, deliberately decoupled
 * from Phase 15's still-open themes: this page hosts whatever terminal
 * settings are real at build time and grows as that phase lands more.
 */
export function TerminalPage() {
  const side = useUiStore((s) => s.terminalSidebarSide);
  const setSide = useUiStore((s) => s.setTerminalSidebarSide);
  const fontFamily = useUiStore((s) => s.terminalFontFamily);
  const setFontFamily = useUiStore((s) => s.setTerminalFontFamily);
  const fontSize = useUiStore((s) => s.terminalFontSize);
  const setFontSize = useUiStore((s) => s.setTerminalFontSize);
  const lineHeight = useUiStore((s) => s.terminalLineHeight);
  const setLineHeight = useUiStore((s) => s.setTerminalLineHeight);
  const keepRecentSessions = useUiStore((s) => s.terminalKeepRecentSessions);
  const setKeepRecentSessions = useUiStore((s) => s.setTerminalKeepRecentSessions);
  const disposeAfterMs = useUiStore((s) => s.terminalDisposeAfterMs);
  const setDisposeAfterMs = useUiStore((s) => s.setTerminalDisposeAfterMs);
  /*
    Through the shared hook, not a second `useQuery` on the same key. React
    Query keys by KEY, not by query function — two `['agents']` observers with
    differently-shaped `queryFn`s share whichever answer landed first, and the
    loser destructures a shape it was never written for.
  */
  const { agents } = useAgents();

  const sessions = useTerminalStore((s) => s.sessions);
  const states = useTerminalStore((s) => s.states);
  const activity = useTerminalStore((s) => s.activity);
  const activityAt = useTerminalStore((s) => s.activityAt);
  const liveAgentId = useTerminalStore((s) => s.liveAgentId);
  const now = useNowTick();
  const rows = activityRows(sessions, states, activity, activityAt, liveAgentId, agents, now);
  const detectedAgentLabels = agents.filter((a) => a.activity !== undefined).map((a) => a.label);

  const renderers = useXtermBudget((s) => s.renderers);
  const rendererRowsList = rendererRows(sessions, states, renderers, agents);

  return (
    <div className="flex flex-col gap-3">
      <SettingsAccordion title="General" icon={<LuSquareTerminal className="h-4 w-4" />} defaultOpen>
        <div className="flex flex-col gap-4 p-3">
          <Choice<TerminalSidebarSide>
            settingKey="terminalSidebarSide"
            label="Session list"
            hint="Which edge of the terminal pane the session sidebar docks to."
            value={side}
            onChange={setSide}
            options={[
              ['left', 'Left'],
              ['right', 'Right'],
            ]}
          />

          <Field
            label="Keybinding"
            hint="The toggle chord is fixed — macOS reserves Cmd+` for window cycling."
          >
            <code className="w-fit rounded bg-muted px-1.5 py-0.5 font-mono text-xs">Ctrl+`</code>
          </Field>
        </div>
      </SettingsAccordion>

      <SettingsAccordion title="Memory" icon={<LuTimer className="h-4 w-4" />}>
        <div className="flex flex-col gap-4 p-3">
          <Field
            settingKey="terminalKeepRecentSessions"
            label="Keep recent sessions mounted"
            hint="Besides the one you're looking at, this many recently-viewed sessions keep a live terminal. Everything else disposes once hidden past the timeout below, and rebuilds from the running shell's own history the moment you switch back — nothing is lost."
          >
            <input
              type="number"
              min={0}
              max={20}
              step={1}
              value={keepRecentSessions}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (!Number.isFinite(next)) return;
                setKeepRecentSessions(Math.max(0, Math.min(20, Math.round(next))));
              }}
              aria-label="Keep recent sessions mounted"
              className="w-20 rounded border border-border bg-card px-2 py-1 text-xs tabular-nums"
            />
          </Field>

          <Field
            settingKey="terminalDisposeAfterMs"
            label="Dispose hidden sessions after"
            hint="Minutes a session may sit outside view before its terminal is torn down. 0 never disposes one."
          >
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={120}
                step={1}
                value={Math.round(disposeAfterMs / 60_000)}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  if (!Number.isFinite(next)) return;
                  setDisposeAfterMs(Math.max(0, Math.round(next)) * 60_000);
                }}
                aria-label="Dispose hidden sessions after (minutes)"
                className="w-20 rounded border border-border bg-card px-2 py-1 text-xs tabular-nums"
              />
              <span className="text-muted-foreground">min</span>
            </div>
          </Field>
        </div>
      </SettingsAccordion>

      <SettingsAccordion title="Appearance" icon={<LuType className="h-4 w-4" />} defaultOpen>
        <div className="flex flex-col gap-4 p-3">
          <Field
            settingKey="terminalFontFamily"
            label="Font family"
            hint="A CSS font-family list, like xterm's own. Blank uses the built-in Nerd Font stack — overriding it opts out of powerline/box-drawing glyph coverage."
          >
            <TextField
              value={fontFamily}
              onChange={setFontFamily}
              label="Font family"
              placeholder={DEFAULT_TERMINAL_FONT_FAMILY}
            />
          </Field>

          <div className="flex items-start justify-between gap-6">
            <div className="space-y-1">
              <p className="text-xs font-medium text-foreground">Font size</p>
              <p className="text-[11px] text-muted-foreground">Applies to every open terminal immediately.</p>
            </div>
            <div className="flex h-8 min-w-[3.5rem] items-center justify-center rounded border border-border bg-card px-3 text-sm font-semibold tabular-nums">
              {fontSize}
            </div>
          </div>
          <div className="flex items-center gap-3" data-setting-key="terminalFontSize">
            <span className="w-8 text-right text-xs text-muted-foreground tabular-nums">
              {TERMINAL_FONT_SIZE_MIN}
            </span>
            <BrandSlider
              min={TERMINAL_FONT_SIZE_MIN}
              max={TERMINAL_FONT_SIZE_MAX}
              step={1}
              value={fontSize}
              onValueChange={setFontSize}
              aria-label="Font size"
              className="flex-1"
            />
            <span className="w-8 text-xs text-muted-foreground tabular-nums">{TERMINAL_FONT_SIZE_MAX}</span>
          </div>
          <p className="text-[11px] text-muted-foreground">Default {DEFAULT_TERMINAL_FONT_SIZE}px</p>

          <div className="flex items-start justify-between gap-6">
            <div className="space-y-1">
              <p className="text-xs font-medium text-foreground">Line height</p>
              <p className="text-[11px] text-muted-foreground">
                A multiple of the font's own line height — above 1 adds breathing room between rows.
              </p>
            </div>
            <div className="flex h-8 min-w-[3.5rem] items-center justify-center rounded border border-border bg-card px-3 text-sm font-semibold tabular-nums">
              {lineHeight.toFixed(2)}
            </div>
          </div>
          <div className="flex items-center gap-3" data-setting-key="terminalLineHeight">
            <span className="w-8 text-right text-xs text-muted-foreground tabular-nums">
              {TERMINAL_LINE_HEIGHT_MIN.toFixed(1)}
            </span>
            <BrandSlider
              min={TERMINAL_LINE_HEIGHT_MIN}
              max={TERMINAL_LINE_HEIGHT_MAX}
              step={0.05}
              value={lineHeight}
              onValueChange={setLineHeight}
              aria-label="Line height"
              className="flex-1"
            />
            <span className="w-8 text-xs text-muted-foreground tabular-nums">
              {TERMINAL_LINE_HEIGHT_MAX.toFixed(1)}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground">Default {DEFAULT_TERMINAL_LINE_HEIGHT.toFixed(2)}</p>
        </div>
      </SettingsAccordion>

      <SettingsAccordion
        title="Agents"
        icon={<LuBot className="h-4 w-4" />}
        count={agents.length}
        defaultOpen
      >
        <div className="p-3">
          <Field
            label="Agent roster"
            hint="Built-in agents merged with your agents.json override (userData). Edit the file, not this list — it reloads on next launch."
          >
            <ul className="flex flex-col gap-1">
              {agents.map((agent) => (
                <li
                  key={agent.id}
                  className="flex items-center gap-2 rounded border border-border px-2 py-1.5 text-xs"
                >
                  <span
                    aria-hidden
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: agent.accent }}
                  />
                  <span className="font-medium">{agent.label}</span>
                  <code
                    className="ml-auto rounded bg-muted px-1 py-0.5 font-mono text-[10px]"
                    data-selectable
                  >
                    {[agent.command, ...agent.args].join(' ')}
                  </code>
                </li>
              ))}
            </ul>
          </Field>
        </div>
      </SettingsAccordion>

      <SettingsAccordion
        title="Agent activity"
        icon={<LuActivity className="h-4 w-4" />}
        count={rows.length}
      >
        <div className="flex flex-col gap-2 p-3">
          <Field
            label="Live sessions"
            hint="The activity glyph in the terminal's session list, spelled out — a detector pinned to one CLI's chrome will break again; this is how it says so."
          >
            {rows.length === 0 ? (
              <p className="text-xs text-muted-foreground">No live agent sessions.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {rows.map((row) => (
                  <li
                    key={row.sessionId}
                    className="flex items-center gap-2 rounded border border-border px-2 py-1.5 text-xs"
                  >
                    <span className="min-w-0 flex-1 truncate font-medium">{row.name}</span>
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10px]">
                      {row.activity}
                    </code>
                    <span className="w-24 shrink-0 text-right text-muted-foreground">
                      {row.lastSeenSecondsAgo === null
                        ? '—'
                        : `last seen ${row.lastSeenSecondsAgo}s ago`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Field>

          <p className="text-xs text-muted-foreground">
            {detectedAgentLabels.length === 0
              ? 'No agent in the roster has an activity detector.'
              : `Has a detector: ${detectedAgentLabels.join(', ')}.`}
          </p>
        </div>
      </SettingsAccordion>

      <SettingsAccordion
        title="Renderer"
        icon={<LuMonitor className="h-4 w-4" />}
        count={rendererRowsList.length}
      >
        <div className="flex flex-col gap-2 p-3">
          <Field
            label="Live sessions"
            hint="Which renderer each live terminal actually landed on. A pane falls to DOM canvas when the process-wide WebGL budget is full or the GPU context was lost — everything still works, only the drawn glyphs degrade."
          >
            {rendererRowsList.length === 0 ? (
              <p className="text-xs text-muted-foreground">No live sessions.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {rendererRowsList.map((row) => (
                  <li
                    key={row.sessionId}
                    className="flex items-center gap-2 rounded border border-border px-2 py-1.5 text-xs"
                  >
                    <span className="min-w-0 flex-1 truncate font-medium">{row.name}</span>
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10px]">
                      {row.renderer === 'webgl'
                        ? 'WebGL'
                        : row.renderer === 'dom'
                          ? 'DOM canvas'
                          : 'unmounted'}
                    </code>
                  </li>
                ))}
              </ul>
            )}
          </Field>
        </div>
      </SettingsAccordion>
    </div>
  );
}
