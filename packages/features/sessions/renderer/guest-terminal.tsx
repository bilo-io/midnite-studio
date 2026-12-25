import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { useEffect, useRef, useState } from 'react';

import { bridge, createReplayReplyGuard, REPORTING_MODES_OFF } from '@midnite/studio-frame';

/**
 * A terminal attached to a session another app's broker serves (Phase 113 Theme O slice 4) — what an
 * app with no pty server of its own (Coder) shows for a live row. Studio never mounts it: its own
 * terminal pane hands a session off between the panel and the Sessions view.
 *
 * Attach, never spawn: it subscribes this window to the pty, writes the broker's snapshot, then streams
 * output and sends keystrokes and resizes. Bytes that arrive while the snapshot is in flight are held
 * and written after it, so nothing shows twice or out of order. Closing the pane only detaches — the
 * session belongs to the app that started it and keeps running. DOM renderer, no WebGL.
 *
 * When main finds the shell at its prompt, mouse and focus reporting go off in this xterm only: a killed
 * program left them on, and the shell would receive a report on every move of the pointer.
 */
export function GuestTerminal({ ptyId, title }: { ptyId: string; title: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [exited, setExited] = useState<number | null>(null);

  useEffect(() => {
    const el = container.current;
    const api = bridge();
    if (!el || !api) return undefined;
    const term = new Terminal({ convertEol: false, cursorBlink: true, fontSize: 12, scrollback: 5000 });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);

    let disposed = false;
    let replayed = false;
    const held: Uint8Array[] = [];
    api.pty.subscribe({ ptyId });
    const show = (bytes: Uint8Array) => {
      if (replayed) term.write(bytes);
      else held.push(bytes);
    };
    const offData = api.pty.onData((event) => {
      if (event.ptyId === ptyId) show(event.data);
    });
    // In order with the output, held or not: what a program sets after this stays set.
    const offCommand = api.pty.onCommandChanged((event) => {
      if (event.ptyId === ptyId && event.atPrompt) show(REPORTING_MODES_OFF);
    });
    const offExit = api.pty.onExit((event) => {
      if (event.ptyId === ptyId) setExited(event.exitCode);
    });
    // Replayed output must not have xterm's answers typed back into the pty.
    const replayGuard = createReplayReplyGuard();
    const flushHeld = () => {
      replayed = true;
      for (const chunk of held.splice(0)) term.write(chunk);
    };
    void api.pty.snapshot({ ptyId }).then(
      ({ bytes, foreground }) => {
        if (disposed) return;
        const atPrompt = foreground?.atPrompt ?? false;
        replayGuard.write(term, bytes, {
          send: (report) => api.pty.input({ ptyId, data: report }),
          allowed: () => !disposed && !atPrompt,
        });
        // Ahead of the held output: the program that set them is gone.
        if (atPrompt) term.write(REPORTING_MODES_OFF);
        flushHeld();
      },
      () => {
        if (!disposed) flushHeld(); // No snapshot: live output must still flow.
      },
    );

    const input = term.onData((data) => {
      if (!replayGuard.blocks(data)) api.pty.input({ ptyId, data });
    });
    const resize = () => {
      try {
        fit.fit();
      } catch {
        return; // Not laid out yet (a hidden pane, jsdom): the next resize fits it.
      }
      if (term.cols > 0 && term.rows > 0) api.pty.resize({ ptyId, cols: term.cols, rows: term.rows });
    };
    resize();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    observer?.observe(el);
    // A reload or a closed window runs no cleanup, and main would go on streaming and probing for nobody.
    const leave = () => api.pty.unsubscribe({ ptyId });
    window.addEventListener('pagehide', leave);

    return () => {
      disposed = true;
      window.removeEventListener('pagehide', leave);
      observer?.disconnect();
      input.dispose();
      offData();
      offCommand();
      offExit();
      leave();
      term.dispose();
    };
  }, [ptyId]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="guest-terminal" aria-label={`Terminal: ${title}`}>
      <div ref={container} className="min-h-0 flex-1 bg-black p-1" />
      {exited !== null ? (
        <p role="status" className="shrink-0 border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
          This session ended (exit {exited}).
        </p>
      ) : null}
    </div>
  );
}
