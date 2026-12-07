import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { LuGamepad2, LuLayers, LuPencilRuler } from 'react-icons/lu';

import { EmptyState } from '@midnite/studio-frame';

import { GameConsoleDrawer } from './game-console-drawer';
import { LevelEditor } from './level/level-editor';
import { LevelsPanel } from './level/levels-panel';
import { isLive, useGameRunStore } from './game-run-store';
import { GameRunnerHost, type GameResolution } from './game-runner-host';
import type { GameMode } from './use-game-mode';

const TABS: readonly { mode: GameMode; label: string; icon: typeof LuGamepad2 }[] = [
  { mode: 'levels', label: 'Levels', icon: LuLayers },
  { mode: 'editor', label: 'Editor', icon: LuPencilRuler },
  { mode: 'play', label: 'Preview', icon: LuGamepad2 },
];

/**
 * The Game Engine's centre panel (Phase 132 Theme B): **Levels** (the scenes), **Editor** (the level editor) and
 * **Preview** (play mode) over one game.
 * Both panels stay mounted — the inactive one is `hidden` — so a run keeps its console and the native game view
 * keeps its stage; `GameRunnerHost`'s `active` flag is what hides that view while the editor shows.
 * `sceneSlot` sits right of the tabs (Theme D's scene picker). `leading` / `trailing` take the side-pane toggles,
 * which sit in the bar's own flow rather than floating over it, so they never cover a tab or the picker.
 */
export function GameCenter({
  game,
  mode,
  onMode,
  resolution,
  sceneSlot,
  leading,
  trailing,
  onPlayFromHere,
}: {
  game: { gameId: string } | null;
  mode: GameMode;
  onMode: (next: GameMode) => void;
  resolution: GameResolution;
  sceneSlot?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  /** Play from here started a run (Phase 140 Theme B): show Play, as the Run button does. */
  onPlayFromHere?: (started: Promise<string | null>) => void;
}) {
  const gameId = game?.gameId ?? null;
  const live = useGameRunStore((s) => isLive(gameId ? s.runs[gameId]?.state : undefined));
  const tabRefs = useRef<Partial<Record<GameMode, HTMLButtonElement | null>>>({});

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = TABS[(index + step + TABS.length) % TABS.length]!;
    onMode(next.mode);
    tabRefs.current[next.mode]?.focus();
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-2">
        {leading ? <div className="flex shrink-0 items-center border-r border-border pr-2">{leading}</div> : null}
        <div role="tablist" aria-label="Game view" className="flex items-center gap-1">
          {TABS.map(({ mode: tab, label, icon: Icon }, index) => {
            const selected = mode === tab;
            return (
              <button
                key={tab}
                ref={(el) => {
                  tabRefs.current[tab] = el;
                }}
                id={`game-tab-${tab}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`game-panel-${tab}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => onMode(tab)}
                onKeyDown={(event) => onKeyDown(event, index)}
                className={`flex h-8 items-center gap-1.5 border-b-2 px-2.5 text-xs font-medium ${
                  selected
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon aria-hidden className="h-3.5 w-3.5" />
                {label}
                {tab === 'play' && live && mode !== 'play' ? (
                  <span
                    role="img"
                    aria-label="Running"
                    className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {sceneSlot}
          {trailing ? <div className="flex items-center border-l border-border pl-2">{trailing}</div> : null}
        </div>
      </div>
      {mode === 'levels' ? (
        <div role="tabpanel" id="game-panel-levels" aria-labelledby="game-tab-levels" className="min-h-0 flex-1">
          <LevelsPanel gameId={gameId} onOpened={() => onMode('editor')} />
        </div>
      ) : null}
      <div
        role="tabpanel"
        id="game-panel-editor"
        aria-labelledby="game-tab-editor"
        hidden={mode !== 'editor'}
        className="min-h-0 flex-1"
      >
        {gameId ? <LevelEditor gameId={gameId} onPlayStarted={onPlayFromHere} /> : <EmptyState icon={LuPencilRuler} title="No game selected" body="Pick a game from the list to edit its levels." />}
      </div>
      <div
        role="tabpanel"
        id="game-panel-play"
        aria-labelledby="game-tab-play"
        hidden={mode !== 'play'}
        className={`min-h-0 flex-1 flex-col ${mode === 'play' ? 'flex' : 'hidden'}`}
      >
        <div className="min-h-0 flex-1">
          <GameRunnerHost gameId={gameId} resolution={resolution} active={mode === 'play'} />
        </div>
        <GameConsoleDrawer gameId={gameId} />
      </div>
    </div>
  );
}
