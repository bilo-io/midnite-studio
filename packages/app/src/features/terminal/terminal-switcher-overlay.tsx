import { useCallback, useEffect } from 'react';

import { ollamaCommand, ollamaOpenArgs } from '@midnite/studio-shared';
import { useOllamaSettings } from '@midnite/studio-feature-models/renderer';

import { useLocalLaunchGuard } from '../../compose/local-launch-guard';
import { useOccluder } from '../../components/use-occluder';
import { useRepos } from '../../services/queries';
import { useUiStore } from '../../store/ui-store';
import { useTerminalStore } from './terminal-store';
import { useTerminalSwitcherOptions, type SwitcherOption } from './use-terminal-switcher-options';

const TILE_ROW = 'flex flex-wrap items-start justify-center gap-3 w-full mt-1';
const CATEGORY_LABEL = 'mb-2 px-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground';

/**
 * An App-Switcher-style HUD overlay for cycling Mod+T's targets.
 *
 * While the user holds Mod (Command on macOS, Ctrl on Linux/Windows), each
 * press of T advances through "Terminal", every INSTALLED agent
 * (`isAgentUnconfigured` — the same predicate the `+` picker's
 * `buildAgentSections` greys a row with), then every local Ollama model. With
 * at least one of each, agents and local models sit under "Frontier" and
 * "Local" headings; cycling runs straight across them. When the user releases the
 * modifier, the overlay dismisses and either opens a plain terminal (exactly
 * what `terminal.new` did before this overlay existed) or starts a session
 * for the highlighted agent — the same `openSession` shape
 * `terminal-panel.tsx`'s own `+` menu uses.
 *
 * A not-installed agent never appears here at all: this is the Mod+T HUD's
 * whole job, not the titlebar primary-agent picker's — that surface still
 * shows every agent, installed or not, and offers to configure one that
 * isn't.
 *
 * Pattern and keyboard model copied from `BrowserSwitcherOverlay`
 * (`features/browser/browser-switcher-overlay.tsx`) rather than reused
 * directly: the two overlays commit to structurally different things (a
 * fixed 3-way enum vs. a dynamic, agent-roster-sized option list that also
 * needs a session opened as its side effect), so sharing the component would
 * have meant threading generics through it for no real duplication saved.
 */
export function TerminalSwitcherOverlay() {
  const open = useUiStore((s) => s.terminalSwitcherOpen);
  const index = useUiStore((s) => s.terminalSwitcherIndex);
  const selectedRepoId = useUiStore((s) => s.selectedRepoId);
  const selectedWorktreePath = useUiStore((s) => s.selectedWorktreePath);
  const { data: repos } = useRepos();
  const { data: ollamaSettings } = useOllamaSettings();
  const guardLocalLaunch = useLocalLaunchGuard();

  const options = useTerminalSwitcherOptions();

  // Register as an occluder while the HUD is up — same reasoning as
  // `BrowserSwitcherOverlay`: native WebContentsView bounds must not punch
  // through it.
  useOccluder(open);

  const commit = useCallback(() => {
    // Read the highlight fresh from the store rather than the `index` this
    // render closed over: a click handler sets the index and commits in the
    // same synchronous callback, before React has re-rendered this
    // component with the new value.
    const highlighted = useUiStore.getState().terminalSwitcherIndex;
    useUiStore.getState().closeTerminalSwitcher();
    const option = options[highlighted] ?? options[0];
    if (!option || !selectedRepoId || !selectedWorktreePath) return;
    // "Not expanded at all" — a session opened onto a collapsed panel would
    // be invisible until the user separately reached for `terminal.toggle`,
    // which defeats the point of this shortcut. Same rule `terminal.new`
    // enforced before this overlay existed.
    const showPanel = () => {
      if (!useUiStore.getState().terminalOpen) useUiStore.getState().setTerminalOpen(true);
    };
    const repoName = repos?.find((r) => r.id === selectedRepoId)?.name ?? 'terminal';
    if (option.kind === 'ollama') {
      const launchCli = ollamaSettings?.launchCli ?? null;
      const model = option.modelName;
      const command = [ollamaCommand(ollamaSettings?.host ?? null), ...ollamaOpenArgs(model, launchCli)].join(' ');
      guardLocalLaunch({ model, cli: launchCli }, () => {
        const session = useTerminalStore.getState().openSession({
          kind: 'shell',
          title: option.label,
          cwd: selectedWorktreePath,
          repoId: selectedRepoId,
        });
        useTerminalStore.getState().queueInput(session.id, `${command}\r`);
        showPanel();
      });
    } else {
      useTerminalStore.getState().openSession({
        kind: option.kind === 'agent' ? 'agent' : 'shell',
        ...(option.kind === 'agent' ? { agentId: option.agent.id } : {}),
        title: repoName,
        cwd: selectedWorktreePath,
        repoId: selectedRepoId,
      });
      showPanel();
    }
  }, [options, selectedRepoId, selectedWorktreePath, repos, ollamaSettings, guardLocalLaunch]);

  useEffect(() => {
    if (!open) return;

    const onKeyUp = (event: KeyboardEvent) => {
      // When Mod (Meta on Mac, Control on Linux/Windows) is released, commit.
      if (
        event.key === 'Meta' ||
        event.key === 'Control' ||
        (!event.metaKey && !event.ctrlKey)
      ) {
        commit();
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        useUiStore.getState().closeTerminalSwitcher();
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        commit();
        return;
      }
      if (
        event.key === 'ArrowRight' ||
        event.key === 'ArrowDown' ||
        (event.key === 'Tab' && !event.shiftKey)
      ) {
        event.preventDefault();
        event.stopPropagation();
        useUiStore.getState().cycleTerminalSwitcher(1, options.length);
        return;
      }
      if (
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowUp' ||
        (event.key === 'Tab' && event.shiftKey)
      ) {
        event.preventDefault();
        event.stopPropagation();
        useUiStore.getState().cycleTerminalSwitcher(-1, options.length);
        return;
      }
      const digit = Number(event.key);
      if (Number.isInteger(digit) && digit >= 1 && digit <= options.length) {
        event.preventDefault();
        event.stopPropagation();
        useUiStore.getState().setTerminalSwitcherIndex(digit - 1);
      }
    };

    const onBlur = () => {
      commit();
    };

    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onBlur);

    return () => {
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [open, options, commit]);

  if (!open) return null;

  // Headings only earn their space when there are two kinds to tell apart.
  const categorized =
    options.some((o) => o.kind === 'agent') && options.some((o) => o.kind === 'ollama');

  const renderTile = (option: SwitcherOption, i: number) => {
    const active = i === index;
    return (
      <button
        key={option.id}
        type="button"
        role="radio"
        aria-checked={active}
        data-testid={`terminal-switcher-option-${option.id}`}
        onClick={() => {
          useUiStore.getState().setTerminalSwitcherIndex(i);
          commit();
        }}
        onMouseEnter={() => useUiStore.getState().setTerminalSwitcherIndex(i)}
        className={`group flex w-20 flex-col items-center gap-2 rounded-xl border p-3 text-center transition-all cursor-pointer ${
          active
            ? 'border-primary bg-primary/15 ring-2 ring-primary/50 shadow-lg scale-102'
            : 'border-border/50 bg-background/40 hover:bg-accent/40 hover:border-border'
        }`}
      >
        {/* Larger than the app's usual icon size (h-4 w-4) — this HUD
            has room to spend, and a bigger glyph is what makes the
            grid scannable at a glance while holding a modifier. */}
        <option.icon
          aria-hidden
          className="h-10 w-10 shrink-0"
          style={
            option.kind === 'agent' && option.agent.accent
              ? { color: option.agent.accent }
              : option.kind === 'ollama'
                ? { color: option.accent }
                : undefined
          }
        />
        <span
          className={`w-full truncate text-xs font-medium ${
            active ? 'text-foreground font-semibold' : 'text-foreground/80'
          }`}
        >
          {option.label}
        </span>
      </button>
    );
  };

  return (
    <div
      role="region"
      aria-label="Terminal and agent switcher"
      data-testid="terminal-switcher-overlay"
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/50 backdrop-blur-xs select-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          useUiStore.getState().closeTerminalSwitcher();
        }
      }}
    >
      <div
        role="radiogroup"
        aria-label="New terminal or agent session"
        className="flex flex-col items-center gap-3 rounded-2xl border border-border/80 bg-card/90 dark:bg-card/85 p-5 shadow-2xl backdrop-blur-xl animate-fade-in max-w-lg w-full mx-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between w-full px-1">
          <span className="text-xs font-semibold text-foreground tracking-wide uppercase">
            New Terminal or Agent
          </span>
          <span className="text-[10px] text-muted-foreground">Release modifier to open</span>
        </div>

        {categorized ? (
          <>
            <div className={TILE_ROW}>{options.map((o, i) => o.kind === 'terminal' && renderTile(o, i))}</div>
            <div role="group" aria-label="Frontier" className="w-full">
              <div className={CATEGORY_LABEL}>Frontier</div>
              <div className={TILE_ROW}>{options.map((o, i) => o.kind === 'agent' && renderTile(o, i))}</div>
            </div>
            <div role="group" aria-label="Local" className="w-full">
              <div className={CATEGORY_LABEL}>Local</div>
              <div className={TILE_ROW}>{options.map((o, i) => o.kind === 'ollama' && renderTile(o, i))}</div>
            </div>
          </>
        ) : (
          <div className={TILE_ROW}>{options.map(renderTile)}</div>
        )}
      </div>
    </div>
  );
}
