import {
  MODEL_DEFAULT_TEXT_MODEL,
  MODEL_ITERATIONS_DEFAULT,
  type ModelGenerateInput,
  type ModelGenerateProgressEvent,
  type ModelGenerateResult,
  type ModelGenerateStage,
  type ModelProviders,
  type ModelSpec,
  type LoopModel,
  type HostedModelProvider,
} from '@midnite/studio-shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { bridge, noBridge, reportFailure, useMediaKit } from '@midnite/studio-frame';

/**
 * Media ▸ Models data hooks. Generation runs in main; this file asks which
 * engines can run, starts/cancels a run and tracks its stage so the viewer can
 * say what is happening while a local model works (it takes a while).
 */
export const MODEL_KEYS = { providers: ['media-model-providers'] as const };

/** The tier the panel shows: a remembered `hosted` falls back to Procedural once Tier 2 is switched off. */
export const effectiveModelTier = (tier: ModelTier, hostedEnabled: boolean): ModelTier => (tier === 'hosted' && !hostedEnabled ? 'procedural' : tier);

/**
 * The engine the panel remembers: `'ollama'` or a headless agent's id. Its own
 * tiny persisted store, like Images' prefs, so Media tabs landing in parallel
 * never race on the `ui-store` migrations.
 */
/**
 * Phase 103: `procedural` (Tier 0, the LLM-designed parts), `sf3d` (Tier 1, local neural image-to-3D) or
 * `hosted` (Tier 2, Meshy/Tripo — offered only while `hostedEnabled` is on).
 */
export type ModelTier = 'procedural' | 'sf3d' | 'hosted';

type ModelPrefs = {
  tier: ModelTier;
  engineId: string;
  ollamaModel: string;
  agentModel: LoopModel;
  /** `''` = the best installed vision model. */
  visionModel: string;
  /** Preview-and-refine passes an iterative (MCP) agent run gets. */
  maxIterations: number;
  /** Tier 2 (Phase 103 Theme K): off by default; Settings ▸ Media ▸ Models switches it on. */
  hostedEnabled: boolean;
  hostedProvider: HostedModelProvider;
  /** Providers whose off-device notice the user has accepted; switching the tier off clears it. */
  hostedAcknowledged: HostedModelProvider[];
  set: (patch: Partial<Omit<ModelPrefs, 'set'>>) => void;
};

export const useModelPrefs = create<ModelPrefs>()(
  persist(
    (set) => ({
      tier: 'procedural',
      engineId: 'ollama',
      ollamaModel: MODEL_DEFAULT_TEXT_MODEL,
      agentModel: 'default',
      visionModel: '',
      maxIterations: MODEL_ITERATIONS_DEFAULT,
      hostedEnabled: false,
      hostedProvider: 'meshy',
      hostedAcknowledged: [],
      set: (patch) => set(patch),
    }),
    { name: 'mstudio.media.model-prefs', storage: createJSONStorage(() => localStorage), version: 1 },
  ),
);

export function useModelProviders() {
  return useQuery<ModelProviders | undefined>({
    queryKey: MODEL_KEYS.providers,
    queryFn: async () => (await bridge()?.media.model.providers())?.providers,
    staleTime: 15_000,
  });
}

export type PendingModelGeneration = {
  generationId: string;
  project: string;
  stage: ModelGenerateStage;
  /** Iterative runs: which preview-and-refine pass this is, out of the budget. */
  iteration?: { n: number; max: number };
  /** Iterative runs with a matched reference: the silhouette score per comparison. */
  score?: { value: number; history: number[] };
  /** Iterative runs: the latest tool the agent called, in words. */
  action?: string;
  /** Iterative runs: the `.obj` being edited, so the tab can follow it live. */
  primary?: string;
};

export function useModelGeneration(repoId: string | null) {
  const client = useQueryClient();
  const { keys } = useMediaKit();
  const [pending, setPending] = useState<Record<string, PendingModelGeneration>>({});
  const [lastError, setLastError] = useState<string | null>(null);

  useEffect(() => {
    const off = bridge()?.media.model.onProgress((event: ModelGenerateProgressEvent) => {
      if (event.repoId !== repoId) return;
      setPending((current) => {
        if (event.status !== 'running') {
          const { [event.generationId]: _done, ...rest } = current;
          return rest;
        }
        return {
          ...current,
          [event.generationId]: {
            generationId: event.generationId,
            project: event.project,
            stage: event.stage ?? current[event.generationId]?.stage ?? 'generating',
            iteration: event.iteration ?? current[event.generationId]?.iteration,
            score: event.score ?? current[event.generationId]?.score,
            action: event.action ?? current[event.generationId]?.action,
            primary: event.primary ?? current[event.generationId]?.primary,
          },
        };
      });
      if (event.status === 'succeeded') void client.invalidateQueries({ queryKey: keys.tab(event.repoId, 'model') });
    });
    return () => off?.();
  }, [client, keys, repoId]);

  const generate = useMutation({
    mutationFn: async (input: Omit<ModelGenerateInput, 'generationId' | 'repoId'>) => {
      if (!repoId) return noBridge<ModelGenerateResult>();
      const generationId = `model-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setLastError(null);
      setPending((current) => ({
        ...current,
        [generationId]: { generationId, project: input.project, stage: input.engine.kind === 'hosted' ? 'remote' : input.image ? 'describing' : 'generating' },
      }));
      const result = (await bridge()?.media.model.generate({ ...input, generationId, repoId })) ?? noBridge<ModelGenerateResult>();
      setPending(({ [generationId]: _done, ...rest }) => rest);
      const cancelled = !result.ok && result.kind === 'error' && result.message === 'cancelled';
      if (!result.ok && !cancelled) {
        setLastError(result.kind === 'error' ? result.message : 'Generation failed.');
        reportFailure(result);
      }
      void client.invalidateQueries({ queryKey: keys.tab(repoId, 'model') });
      return result;
    },
  });

  const cancelAll = () => {
    for (const id of Object.keys(pending)) void bridge()?.media.model.cancel({ generationId: id });
  };

  return { generate, pending: Object.values(pending), cancelAll, lastError };
}

/** Save-as of one generated model in `.obj` or `.fbx`; a dismissed dialog is not an error. */
export function useModelExport(repoId: string | null, defaultDir: string | null) {
  return useMutation({
    mutationFn: async (input: { project: string; path: string; format: 'obj' | 'fbx'; spec?: ModelSpec }) => {
      if (!repoId) return noBridge<{ dest: string }>();
      const result =
        (await bridge()?.media.model.export({ repoId, ...input, ...(defaultDir ? { defaultDir } : {}) })) ??
        noBridge<{ dest: string }>();
      const dismissed = !result.ok && result.kind === 'error' && result.message === 'cancelled';
      if (!dismissed) reportFailure(result);
      return result;
    },
  });
}

/** Persist an edited design: rewrites the sidecar and the obj/mtl/fbx trio. */
export function useModelSaveEdit(repoId: string | null) {
  const client = useQueryClient();
  const { keys } = useMediaKit();
  return useMutation({
    mutationFn: async (input: { project: string; path: string; spec: ModelSpec }) => {
      if (!repoId) return noBridge<{ files: string[] }>();
      const result = (await bridge()?.media.model.saveEdit({ repoId, ...input })) ?? noBridge<{ files: string[] }>();
      reportFailure(result);
      if (result.ok) void client.invalidateQueries({ queryKey: keys.tab(repoId, 'model') });
      return result;
    },
  });
}
