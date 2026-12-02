import type { ComponentType } from 'react';

import type { PromptsManifest } from '../manifest';

export { promptsManifest, type PromptsManifest } from '../manifest';
export * from './assemble';
export * from './context-bridge';
export * from './context-budget';
export * from './context-collector';
export * from './context-format';
export * from './context-tokens';
export * from './tokenizer';
// The Prompt Lab (Phase 110 Theme D): its host port, and the Lab's pure helpers for a host to reuse.
export { PromptsHostProvider, usePromptsHost, type PromptHandoff, type PromptsHost } from './lab/host';
export { combinedPrompt, toMarkdown } from './lab/draft';
// The comparison run (Theme F): the lane a host plugs in, and the target shape it lists.
export { createChatsLaneRunner } from './lab/compare/chats-lane';
export { isHostedOllamaModel, isLoopbackHost, type ComparisonTarget, type TargetRunner, type TargetRunEvent, type TargetRunOutcome } from './lab/compare/run';

type ViewIds = PromptsManifest['views'][number]['id'];

/** Each view as a loader, so the composer keeps it in its own lazy chunk. */
export const promptsViews = {
  prompts: () => import('./lab/prompts-view').then((m) => m.PromptsView),
} satisfies Record<ViewIds, () => Promise<ComponentType>>;
