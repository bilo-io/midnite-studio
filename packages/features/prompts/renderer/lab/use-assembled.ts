import { useEffect, useMemo, useRef, useState } from 'react';

import { bridge } from '@midnite/studio-frame';

import { assemblePrompt, type AssembledPrompt, type AssembleTemplate } from '../assemble';
import { createBridgeContextPorts } from '../context-bridge';
import type { ContextPorts, PortResult } from '../context-collector';
import { createTokenizerClient, type TokenizerClient } from '../tokenizer/client';
import type { TokenCounts } from '../tokenizer/engine';
import { combinedPrompt } from './draft';

/**
 * The live preview (Phase 110 Theme D): the draft and its values through Theme B's assembly pipeline, then
 * Theme C's tokenizer. Debounced, and sequence-numbered so a slow resolution never overwrites a newer one.
 */

/** How long typing must pause before the pipeline runs: context reads hit git and the disk. */
export const ASSEMBLE_DEBOUNCE_MS = 300;

const noRepo = async <T,>(): Promise<PortResult<T>> => ({ ok: false, message: 'select a repository to resolve repository context' });

/** Ports for no repository: every context token reports why it is empty instead of reading anything. */
export const NO_REPO_PORTS: ContextPorts = {
  listFiles: noRepo,
  status: noRepo,
  fileDiff: noRepo,
  readFile: noRepo,
  history: noRepo,
  graph: noRepo,
};

export interface LivePreview {
  assembled: AssembledPrompt | null;
  /** Every tokenizer's estimate for the whole assembled prompt. */
  counts: TokenCounts | null;
  /** True while a newer assembly is pending or running. */
  pending: boolean;
  error: string | null;
}

export function useAssembledPrompt(
  template: AssembleTemplate,
  values: Readonly<Record<string, string>>,
  repo: { repoId: string | null; worktreePath?: string },
  createTokenizer?: () => TokenizerClient,
  budgetTokens?: number,
): LivePreview {
  const [state, setState] = useState<LivePreview>({ assembled: null, counts: null, pending: true, error: null });
  const seq = useRef(0);

  const tokenizer = useMemo(() => (createTokenizer ? createTokenizer() : createTokenizerClient()), [createTokenizer]);
  useEffect(() => () => tokenizer.dispose(), [tokenizer]);

  const { repoId, worktreePath } = repo;
  const ports = useMemo<ContextPorts>(() => {
    const api = bridge();
    return api && repoId ? createBridgeContextPorts(api, repoId, worktreePath) : NO_REPO_PORTS;
  }, [repoId, worktreePath]);

  const { systemPrompt, userTemplate, variables } = template;
  useEffect(() => {
    const id = ++seq.current;
    setState((s) => (s.pending ? s : { ...s, pending: true }));
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const assembled = await assemblePrompt({ systemPrompt, userTemplate, variables }, values, ports, budgetTokens ? { budgetTokens } : {});
          const counts = await tokenizer.count(combinedPrompt(assembled));
          if (id === seq.current) setState({ assembled, counts, pending: false, error: null });
        } catch (error) {
          if (id === seq.current) setState({ assembled: null, counts: null, pending: false, error: error instanceof Error ? error.message : String(error) });
        }
      })();
    }, ASSEMBLE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [systemPrompt, userTemplate, variables, values, ports, tokenizer, budgetTokens]);

  return state;
}
