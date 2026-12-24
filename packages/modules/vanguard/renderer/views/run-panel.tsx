import { LazyOutputView, isOutputSession, useOutputSessions, useTerminalStore } from '@midnite/studio-feature-terminal/renderer';
import { useMemo } from 'react';
import { LuSquareTerminal, LuX } from 'react-icons/lu';

/**
 * A confirmed action's live run, docked under the Guardian page. This app has no terminal panel of its own (it only
 * reads Studio's sessions), so it shows the same read-only tabs Studio lists in its terminal, over the same channels.
 * Nothing here can type at a run, and closing a tab does not stop one.
 */
export function RunPanel() {
  const sessions = useTerminalStore((s) => s.sessions);
  const activeId = useTerminalStore((s) => s.activeId);
  const states = useTerminalStore((s) => s.states);
  const exitCodes = useTerminalStore((s) => s.exitCodes);
  useOutputSessions((sessionId) => useTerminalStore.getState().setActive(sessionId));

  const runs = useMemo(() => sessions.filter(isOutputSession), [sessions]);
  const active = runs.find((s) => s.id === activeId) ?? runs.at(-1);
  if (!active) return null;
  const ended = states[active.id] === 'exited' ? { ok: exitCodes[active.id] === 0 } : null;

  return (
    <section aria-label="Live action output" className="flex h-72 max-h-[50%] shrink-0 flex-col border-t border-border bg-background">
      <ul className="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-border px-2">
        {runs.map((run) => {
          const name = run.name ?? run.title;
          const running = states[run.id] === 'open';
          return (
            <li key={run.id} className={`flex shrink-0 items-center rounded text-xs ${run.id === active.id ? 'bg-accent' : 'hover:bg-accent/50'}`}>
              <button
                type="button"
                aria-current={run.id === active.id ? 'true' : undefined}
                onClick={() => useTerminalStore.getState().setActive(run.id)}
                className="flex items-center gap-1.5 py-1 pl-2 pr-1"
              >
                <LuSquareTerminal aria-hidden className="size-3.5 shrink-0" />
                <span className="max-w-56 truncate">{name}</span>
                <span className="text-muted-foreground">{running ? 'running' : exitCodes[run.id] === 0 ? 'done' : 'failed'}</span>
              </button>
              <button
                type="button"
                aria-label={running ? `Close ${name} (the action keeps running)` : `Close ${name}`}
                onClick={() => useTerminalStore.getState().closeSession(run.id)}
                className="rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <LuX aria-hidden className="size-3.5" />
              </button>
            </li>
          );
        })}
      </ul>
      <LazyOutputView key={active.id} sessionId={active.id} active ended={ended} layoutClassName="min-h-0 flex-1" />
    </section>
  );
}
