import type { GameLevelHistoryResult, LevelNotes } from '@midnite/studio-shared';
import { EMPTY_LEVEL_NOTES } from '@midnite/studio-shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { bridge, noBridge, reportFailure } from '@midnite/studio-frame';

import { LEVEL_KEYS } from './use-levels';

/** History and comment pins (Phase 145 Themes B to D) as the renderer reads them. */
const HISTORY_KEY = (gameId: string, scene: string) => [...LEVEL_KEYS.level(gameId, scene), 'history'] as const;
const AT_KEY = (gameId: string, scene: string, sha: string) => [...LEVEL_KEYS.level(gameId, scene), 'at', sha] as const;
const NOTES_KEY = (gameId: string, scene: string) => [...LEVEL_KEYS.level(gameId, scene), 'notes'] as const;

const failureText = (result: { kind: string; message?: string }): string => result.message ?? 'The request failed.';

/** The first page of the commits that touched a scene; `enabled` keeps a closed panel from running `git log`. */
export function useLevelHistory(gameId: string, scene: string, enabled: boolean) {
  return useQuery<GameLevelHistoryResult>({
    queryKey: HISTORY_KEY(gameId, scene),
    enabled,
    queryFn: async () => {
      const result = await bridge()?.games.levels.history({ gameId, scene });
      if (!result) throw new Error('The app bridge is not available.');
      if (!result.ok) throw new Error(failureText(result));
      return result.value;
    },
  });
}

/** A scene as one commit had it. A commit never changes, so it is cached for good. */
export function useLevelAt(gameId: string, scene: string, sha: string | null) {
  return useQuery({
    queryKey: sha ? AT_KEY(gameId, scene, sha) : [...LEVEL_KEYS.all, 'at-none'],
    enabled: sha !== null,
    staleTime: Infinity,
    queryFn: async () => {
      const result = await bridge()?.games.levels.at({ gameId, scene, sha: sha! });
      if (!result) throw new Error('The app bridge is not available.');
      if (!result.ok) throw new Error(failureText(result));
      return result.value;
    },
  });
}

/** A scene's comment pins; a scene with none is the empty set. */
export function useLevelNotes(gameId: string, scene: string) {
  return useQuery<LevelNotes>({
    queryKey: NOTES_KEY(gameId, scene),
    queryFn: async () => {
      try {
        const result = await bridge()?.games.levels.notes({ gameId, scene });
        return result?.ok ? result.value.notes : EMPTY_LEVEL_NOTES;
      } catch {
        // A pin file that cannot be read is a level with no pins, never a broken editor.
        return EMPTY_LEVEL_NOTES;
      }
    },
  });
}

/** Write the pins as one commit that names only the notes file; the cache takes the new pins at once. */
export function useSaveLevelNotes(gameId: string, scene: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (req: { notes: LevelNotes; summary: string }) =>
      (await bridge()?.games.levels.setNotes({ gameId, scene, notes: req.notes, summary: req.summary })) ?? noBridge<{ sha: string | null }>(),
    onSuccess: (result, req) => {
      reportFailure(result);
      if (!result.ok) return;
      client.setQueryData(NOTES_KEY(gameId, scene), req.notes);
      // The pin commit is itself history of the notes file only, so the level's own history is unchanged.
    },
  });
}
