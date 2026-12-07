import { useEffect, useState } from 'react';

import type { GameAddResult, GameEngineTab } from '@midnite/studio-shared';
import { LuGamepad2 } from 'react-icons/lu';

import { EmptyState, useMediaKit } from '@midnite/studio-frame';

import { AdoptGameSheet } from './adopt-game-sheet';
import { GameCenter } from './game-center';
import { GameCreatePanel } from './game-create-panel';
import { GameDoctorPanel } from './game-doctor-panel';
import { useDoctorRequest } from './game-doctor-store';
import { GameDetailPanel } from './game-detail-panel';
import { GameExportBar } from './game-export-bar';
import { GameExplorer } from './game-explorer';
import type { GameResolution } from './game-runner-host';
import { ScenePicker } from './level/scene-picker';
import { GameRunnerToolbar } from './game-runner-toolbar';
import { engineTabToMode, modeToEngineTab, useGameMode, type GameMode } from './use-game-mode';
import { useAddGame, useGameEvents, useGames, useGamesSettings } from './use-games';
import { useGameHost } from './host';

/** The Game Engine tab's own state, for a host that does not drive it (a plain tab, a test). */
const useLocalEngineTab = (): readonly [GameEngineTab, (tab: GameEngineTab) => void] => useState<GameEngineTab>('editor');

/** The agent's event subscription when the app has no agent: nothing to hear. */
const noEvents = (): void => undefined;

/**
 * The Game Engine view (Phase 107's Media ▸ Games, moved to the GameDev rail group). Unlike Docs/Images/Audio/Models it is not
 * repo-scoped — a game is its own git repo under the games location — so it
 * renders with no repo open, like Video.
 *
 * - **Explorer**: game repos, with a **New game** button.
 * - **Centre**: **Levels**, **Editor** and **Preview** tabs (Phase 132 Theme B). Preview holds the sandboxed runner
 *   (a native view floats over the stage div) with its console drawer; the run controls sit in the middle of
 *   the top bar, between the game's name and the export bar.
 * - **Right**: the create form (with an optional first prompt), or the
 *   selected game's details over the create-and-iterate agent panel (Theme M).
 */
export function GameTab() {
  const { MediaLayout, MediaPaneToggles, useMediaOpenFor, clearMediaOpenRequest } = useMediaKit();
  const { agent, useEngineTab } = useGameHost();
  const [engineTab, setEngineTab] = (useEngineTab ?? useLocalEngineTab)();
  useGameEvents();
  (agent?.useEvents ?? noEvents)();
  const games = useGames();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [resolution, setResolution] = useState<GameResolution>('fit');
  const settings = useGamesSettings();
  const { modeOf, setMode: setGameMode, onPlay: onGamePlay } = useGameMode(settings.data?.settings?.pauseWhenEditing ?? true);
  // The engine tab (Levels, Editor, Preview) is the host's, so a deep link or the rail can drive it; the per-game
  // mode map below keeps the pause-when-leaving-Preview policy, and follows the tab.
  const wanted = engineTabToMode(engineTab);
  const setMode = (gameId: string, next: GameMode) => {
    setGameMode(gameId, next);
    setEngineTab(modeToEngineTab(next));
  };
  const onPlay = (gameId: string, started?: Promise<string | null>) => {
    onGamePlay(gameId, started);
    setEngineTab('preview');
  };
  // Phase 112 Theme E — an agent's `game_open` and a reveal both arrive as a request for a game id.
  const openRequest = useMediaOpenFor('game', null);
  useEffect(() => {
    if (!openRequest) return;
    setSelectedId(openRequest.project);
    setMode(openRequest.project, 'editor');
    setCreating(false);
    clearMediaOpenRequest();
    // `setMode` follows the mode map; the request is consumed once, here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequest, clearMediaOpenRequest]);
  // Phase 149 Theme G: the Doctor panel replaces the detail panel for one game until it is closed.
  const [doctorFor, setDoctorFor] = useState<string | null>(null);
  const doctorRequest = useDoctorRequest((s) => s.requested);
  const clearDoctorRequest = useDoctorRequest((s) => s.clear);
  useEffect(() => {
    if (!doctorRequest) return;
    setSelectedId(doctorRequest);
    setCreating(false);
    setDoctorFor(doctorRequest);
    clearDoctorRequest();
  }, [doctorRequest, clearDoctorRequest]);
  const selected = (games.data ?? []).find((game) => game.gameId === selectedId) ?? null;
  const selectedGameId = selected?.gameId ?? null;
  const shownMode = selectedGameId ? modeOf(selectedGameId) : wanted;
  useEffect(() => {
    if (selectedGameId && modeOf(selectedGameId) !== wanted) setGameMode(selectedGameId, wanted);
    // Follows the host's tab; `setGameMode` and `modeOf` change with the mode map this effect writes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, selectedGameId]);

  const select = (gameId: string) => {
    setSelectedId(gameId);
    // Picking a game opens its editor, unless the Levels tab is showing: then it lists the new game's levels.
    setMode(gameId, wanted === 'levels' ? 'levels' : 'editor');
    setCreating(false);
    setDoctorFor(null);
  };

  const addGame = useAddGame();
  // Phase 149 Theme F: a folder with no manifest comes back as a proposal the user confirms in the sheet.
  const [adopting, setAdopting] = useState<Extract<
    GameAddResult,
    { status: 'needs-manifest' }
  > | null>(null);
  const onAdded = (result: { ok: true; value: GameAddResult } | { ok: false }) => {
    if (!result.ok) return;
    const added = result.value;
    if (added.status === 'needs-manifest') setAdopting(added);
    else if (added.status !== 'cancelled') {
      setAdopting(null);
      select(added.gameId);
    }
  };
  const openGame = () => addGame.mutate(undefined, { onSuccess: onAdded });

  return (
    <>
      {adopting ? (
        <AdoptGameSheet
          path={adopting.path}
          proposed={adopting.proposed}
          diagnosis={adopting.diagnosis}
          busy={addGame.isPending}
          onCancel={() => setAdopting(null)}
          onConfirm={(confirmManifest) =>
            addGame.mutate({ path: adopting.path, confirmManifest }, { onSuccess: onAdded })
          }
        />
      ) : null}
      <MediaLayout
        tab="game"
        explorerLabel="Games"
        detailLabel="Game details"
        detailName="details"
        floatingToggles={false}
        toolbar={
          <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
            <span
              className="min-w-0 truncate text-left text-xs font-semibold"
              title={selected?.name}
            >
              {selected?.name ?? ''}
            </span>
            <GameRunnerToolbar
              gameId={selected?.gameId ?? null}
              resolution={resolution}
              onResolution={setResolution}
              onPlay={(started) => selected && onPlay(selected.gameId, started)}
            />
            <div className="justify-self-end">
              <GameExportBar gameId={selected?.gameId ?? null} />
            </div>
          </div>
        }
        explorer={
          <GameExplorer
            selectedId={selectedId}
            onSelect={select}
            onNew={() => setCreating(true)}
            onOpen={openGame}
            opening={addGame.isPending}
          />
        }
        content={
          <GameCenter
            game={selected}
            mode={shownMode}
            onMode={(next) => (selected ? setMode(selected.gameId, next) : setEngineTab(modeToEngineTab(next)))}
            resolution={resolution}
            onPlayFromHere={(started) => selected && onPlay(selected.gameId, started)}
            sceneSlot={<ScenePicker gameId={selected?.gameId ?? null} />}
            leading={<MediaPaneToggles tab="game" hasDetail side="start" explorerName="games" />}
            trailing={<MediaPaneToggles tab="game" hasDetail side="end" detailName="details" />}
          />
        }
        detail={
          creating || !selected ? (
            creating || (games.data ?? []).length === 0 ? (
              <GameCreatePanel onCreated={select} />
            ) : (
              <EmptyState
                icon={LuGamepad2}
                title="No game selected"
                body="Pick one from the list to see its details."
              />
            )
          ) : doctorFor === selected.gameId ? (
            <GameDoctorPanel key={selected.gameId} gameId={selected.gameId} name={selected.name} onClose={() => setDoctorFor(null)} />
          ) : (
            <GameDetailPanel game={selected} />
          )
        }
      />
    </>
  );
}
