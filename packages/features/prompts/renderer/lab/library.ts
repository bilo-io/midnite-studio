import { bridge } from '@midnite/studio-frame';
import type { PromptTemplate, PromptTemplateEntry, PromptTemplateProblem, PromptTemplateScope } from '@midnite/studio-shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

/**
 * The Prompt Lab's data layer (Phase 110 Theme D): Theme A's `prompts.list/save/delete` channels behind
 * react-query. Saves and deletes answer the `GitOpResult` envelope; a failure resolves (never throws) so the
 * view renders the message.
 */

export const promptsKeys = {
  list: (repoId: string | null) => ['prompts', 'list', repoId ?? ''] as const,
};

export interface PromptLibrary {
  templates: PromptTemplateEntry[];
  problems: PromptTemplateProblem[];
}

const EMPTY: PromptLibrary = { templates: [], problems: [] };

export function usePromptLibrary(repoId: string | null) {
  return useQuery<PromptLibrary>({
    queryKey: promptsKeys.list(repoId),
    queryFn: async () => {
      const api = bridge();
      if (!api) return EMPTY;
      return api.prompts.list(repoId ? { repoId } : undefined);
    },
  });
}

export type LibraryResult<T = undefined> = { ok: true; value: T } | { ok: false; message: string };

const message = (res: { ok: false; message?: string; kind?: string }): string => res.message ?? res.kind ?? 'failed';

export function useSavePrompt(repoId: string | null) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ scope, template }: { scope: PromptTemplateScope; template: PromptTemplate }): Promise<LibraryResult<PromptTemplateEntry>> => {
      const api = bridge();
      if (!api) return { ok: false, message: 'Saving needs the desktop app.' };
      if (scope === 'repo' && !repoId) return { ok: false, message: 'Select a repository to save into it.' };
      try {
        const res = await api.prompts.save({ scope, ...(scope === 'repo' && repoId ? { repoId } : {}), template });
        return res.ok ? { ok: true, value: res.value } : { ok: false, message: message(res) };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['prompts', 'list'] }),
  });
}

export function useDeletePrompt(repoId: string | null) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ scope, id }: { scope: PromptTemplateScope; id: string }): Promise<LibraryResult> => {
      const api = bridge();
      if (!api) return { ok: false, message: 'Deleting needs the desktop app.' };
      try {
        const res = await api.prompts.delete({ scope, ...(scope === 'repo' && repoId ? { repoId } : {}), id });
        return res.ok ? { ok: true, value: undefined } : { ok: false, message: message(res) };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['prompts', 'list'] }),
  });
}
