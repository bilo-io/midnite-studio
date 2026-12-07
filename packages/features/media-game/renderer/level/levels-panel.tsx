import { LuLayers, LuPlay, LuPlus } from 'react-icons/lu';

import { EmptyState } from '@midnite/studio-frame';

import { useLevelStore } from './level-store';
import { useSceneNavigator } from './scene-picker';
import { useLevels } from './use-levels';

/**
 * The Game Engine's Levels tab: the selected game's scenes as a list. Picking one opens its level in the Editor
 * (`onOpened` switches the tab) and moves a running game there, exactly as the scene picker in the tab strip does.
 */
export function LevelsPanel({ gameId, onOpened }: { gameId: string | null; onOpened: () => void }) {
  const levels = useLevels(gameId);
  const { request, dialog, notice, open } = useSceneNavigator(gameId);

  if (!gameId) {
    return <EmptyState icon={LuLayers} title="No game selected" body="Pick a game from the list to see its levels." />;
  }
  const scenes = levels.data?.scenes ?? [];
  const start = levels.data?.start ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border px-3 text-xs">
        <span className="font-medium">{scenes.length === 1 ? '1 level' : `${scenes.length} levels`}</span>
        {notice ? <span role="status" className="text-muted-foreground">{notice}</span> : null}
        <button
          type="button"
          onClick={() => useLevelStore.getState().openNewScene(gameId)}
          className="flex items-center gap-1 rounded border border-border px-2 py-1 hover:bg-accent"
        >
          <LuPlus aria-hidden className="h-3 w-3" />
          New scene
        </button>
      </div>
      {scenes.length === 0 ? (
        <EmptyState
          icon={LuLayers}
          title={levels.isLoading ? 'Loading levels' : 'No levels yet'}
          body={levels.isLoading ? 'Reading the game folder.' : 'Add a scene to start laying out a level.'}
        />
      ) : (
        <ul aria-label="Levels" className="min-h-0 flex-1 divide-y divide-border/60 overflow-y-auto">
          {scenes.map((entry) => {
            const current = open?.scene === entry.scene;
            return (
              <li key={entry.scene}>
                <button
                  type="button"
                  onClick={() => request(entry.scene, onOpened)}
                  aria-current={current ? 'true' : undefined}
                  className={`flex w-full items-center gap-3 px-3 py-2 text-left text-xs hover:bg-accent ${current ? 'bg-accent/60' : ''}`}
                >
                  <LuLayers aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-medium">{entry.scene}</span>
                  {entry.scene === start ? (
                    <span className="flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">
                      <LuPlay aria-hidden className="h-2.5 w-2.5" />
                      Start
                    </span>
                  ) : null}
                  {entry.dimension ? <span className="text-[10px] uppercase text-muted-foreground">{entry.dimension}</span> : null}
                  {entry.issue ? <span className="truncate text-[10px] text-destructive" title={entry.issue}>Needs attention</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {dialog}
    </div>
  );
}
