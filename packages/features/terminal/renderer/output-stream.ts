import type { MidniteStudioBridge } from '@midnite/studio-shared';

type OutputBridge = MidniteStudioBridge['terminal']['output'];

/**
 * One output tab's text, in order and without gaps or repeats: the snapshot first, then every live chunk past it.
 *
 * A chunk can be in flight while the snapshot is taken, so it may arrive both ways. Offsets settle it: whatever is
 * already written is trimmed off. Returns a stop function; nothing is written after it.
 */
export function followOutput(output: OutputBridge, sessionId: string, write: (text: string) => void): () => void {
  let stopped = false;
  /** Offset of the next character to write; null until the snapshot is in. */
  let next: number | null = null;
  let held: { offset: number; text: string }[] = [];

  const take = (chunk: { offset: number; text: string }): void => {
    const from = next ?? 0;
    const end = chunk.offset + chunk.text.length;
    if (end <= from) return;
    write(chunk.offset < from ? chunk.text.slice(from - chunk.offset) : chunk.text);
    next = end;
  };

  const off = output.onData((event) => {
    if (stopped || event.sessionId !== sessionId) return;
    if (next === null) held.push(event);
    else take(event);
  });
  const begin = (snap: { text: string; end: number }): void => {
    if (stopped) return;
    if (snap.text.length > 0) write(snap.text);
    next = snap.end;
    for (const chunk of held) take(chunk);
    held = [];
  };
  // A snapshot that fails must not strand the live text behind it.
  void output.snapshot({ sessionId }).then(begin, () => begin({ text: '', end: 0 }));

  return () => {
    stopped = true;
    held = [];
    off();
  };
}
