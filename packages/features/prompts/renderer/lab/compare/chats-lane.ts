import type { MidniteStudioBridge } from '@midnite/studio-shared';

import type { TargetRunner, TargetRunOutcome } from './run';

/**
 * A {@link TargetRunner} over the chats lane (Phase 110 Theme F) — the trusted path main already has to every
 * roster agent CLI (print mode) and to local Ollama, with streamed text, usage and cancel.
 *
 * Each run is an **ephemeral** chat: main keeps it in memory only, never lists it in Chats, and removes it when
 * its turn ends — so a reload mid-run leaves nothing behind. It runs in **Ask** mode (the CLI's read-only or
 * plan mode: it never edits files) with **no repository**, in the chat's own scratch directory. The runner
 * deletes it as well once the turn settles.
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
    const cleanup: { unsubscribe?: () => void; onAbort?: () => void; grace?: ReturnType<typeof setTimeout> } = {};
    try {
      const created = await chats.create({
        engine: target.engine,
        agentProfileId: target.agentProfileId,
        model: target.model,
        mode: 'ask',
        repoId: null,
        ephemeral: true,
      });
      if (!created.ok) return { status: 'error', error: failure(created) };
      const id = created.value.chat.id;
      chatId = id;
      if (signal.aborted) return { status: 'cancelled' };

      let assistantId: string | null = null;
      const settled = new Promise<TargetRunOutcome>((resolve) => {
        cleanup.unsubscribe = chats.onEvent((event) => {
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
        cleanup.onAbort = () => {
          void chats.cancel({ chatId: id }).catch(() => undefined);
          cleanup.grace = setTimeout(() => resolve({ status: 'cancelled' }), grace);
        };
        signal.addEventListener('abort', cleanup.onAbort, { once: true });
      });

      const sent = await chats.send({ chatId: id, text: prompt });
      if (!sent.ok) return { status: 'error', error: failure(sent) };
      assistantId = sent.value.messageId;
      // Aborted while the send was in flight: main had no turn to cancel then, so cancel it now it has one.
      if (signal.aborted) void chats.cancel({ chatId: id }).catch(() => undefined);
      return await settled;
    } catch (error) {
      return { status: 'error', error: msg(error) };
    } finally {
      if (cleanup.onAbort) signal.removeEventListener('abort', cleanup.onAbort);
      if (cleanup.grace !== undefined) clearTimeout(cleanup.grace);
      cleanup.unsubscribe?.();
      if (chatId) {
        const id = chatId;
        // A turn still running is cancelled first, so deleting never strands a CLI process.
        await chats.cancel({ chatId: id }).catch(() => undefined);
        await chats.delete({ ids: [id] }).catch(() => undefined);
      }
    }
  };
}
