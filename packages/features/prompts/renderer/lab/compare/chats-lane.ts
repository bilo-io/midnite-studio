import type { MidniteStudioBridge } from '@midnite/studio-shared';

import type { TargetRunner, TargetRunOutcome } from './run';

/**
 * A {@link TargetRunner} over the chats lane (Phase 110 Theme F) — the trusted path main already has to every
 * roster agent CLI (print mode) and to local Ollama, with streamed text, usage and cancel.
 *
 * Each run is a throwaway chat: **Ask** mode (read-only — never edits files) and **no repository** (the CLI
 * runs in the chat's own scratch directory, so the only repository content it sees is what the assembled
 * prompt already carries). It is deleted once the turn settles, so the comparison leaves nothing in Chats.
 *
 * Never rejects: a failed create or send, a thrown invoke, or a turn that never settles after a cancel all
 * come back as an outcome.
 */

type ChatsBridge = Pick<MidniteStudioBridge['chats'], 'create' | 'send' | 'cancel' | 'delete' | 'onEvent'>;

/** How long a cancelled turn may take to settle before the run stops waiting for it. */
export const CANCEL_GRACE_MS = 5_000;

const msg = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const failure = (res: { ok: false } & Record<string, unknown>): string =>
  typeof res['message'] === 'string' ? (res['message'] as string) : 'The chats lane refused the run';

export function createChatsLaneRunner(chats: ChatsBridge, opts: { cancelGraceMs?: number } = {}): TargetRunner {
  const grace = opts.cancelGraceMs ?? CANCEL_GRACE_MS;
  return async (target, prompt, { signal, onEvent }) => {
    if (signal.aborted) return { status: 'cancelled' };
    let chatId: string | null = null;
    let unsubscribe: (() => void) | null = null;
    let onAbort: (() => void) | null = null;
    try {
      const created = await chats.create({
        engine: target.engine,
        agentProfileId: target.agentProfileId,
        model: target.model,
        mode: 'ask',
        repoId: null,
      });
      if (!created.ok) return { status: 'error', error: failure(created) };
      const id = created.value.chat.id;
      chatId = id;
      if (signal.aborted) return { status: 'cancelled' };

      let assistantId: string | null = null;
      const settled = new Promise<TargetRunOutcome>((resolve) => {
        unsubscribe = chats.onEvent((event) => {
          if (event.chatId !== id) return;
          if (event.kind === 'delta' && (assistantId === null || event.messageId === assistantId)) onEvent({ kind: 'delta', text: event.text });
          else if (event.kind === 'usage' && event.usage.outputTokens !== undefined) onEvent({ kind: 'usage', outputTokens: event.usage.outputTokens });
          else if (event.kind === 'message' && event.message.role === 'assistant') {
            assistantId = event.message.id;
            const s = event.message.status;
            if (s === 'done') resolve({ status: 'done' });
            else if (s === 'cancelled') resolve({ status: 'cancelled' });
            else if (s === 'error') resolve({ status: 'error', error: event.message.error ?? 'The model failed' });
          } else if (event.kind === 'removed') resolve({ status: 'cancelled' });
        });
        onAbort = () => {
          void chats.cancel({ chatId: id }).catch(() => undefined);
          setTimeout(() => resolve({ status: 'cancelled' }), grace);
        };
        signal.addEventListener('abort', onAbort, { once: true });
      });

      const sent = await chats.send({ chatId: id, text: prompt });
      if (!sent.ok) return { status: 'error', error: failure(sent) };
      assistantId = sent.value.messageId;
      return await settled;
    } catch (error) {
      return { status: 'error', error: msg(error) };
    } finally {
      if (onAbort) signal.removeEventListener('abort', onAbort);
      (unsubscribe as (() => void) | null)?.();
      if (chatId) {
        const id = chatId;
        // A turn still running is cancelled first, so deleting never strands a CLI process.
        await chats.cancel({ chatId: id }).catch(() => undefined);
        await chats.delete({ ids: [id] }).catch(() => undefined);
      }
    }
  };
}
