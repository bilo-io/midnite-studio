import { FitAddon } from '@xterm/addon-fit';
import { Terminal, type ITheme } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { useEffect, useRef } from 'react';
import { LuEye } from 'react-icons/lu';

import { bridge, shouldEscapeTerminal } from '@midnite/studio-frame';

import { enableUnicode11 } from './enable-unicode11';
import { followOutput } from './output-stream';
import { terminalFontOptions, type TerminalFontSettings } from './terminal-font';
import { attachTerminalLinks } from './terminal-links';
import { DARK_THEME, LIGHT_THEME } from './terminal-themes';

export type OutputViewProps = {
  sessionId: string;
  active: boolean;
  /** How the run ended; null while it is going. */
  ended: { ok: boolean } | null;
  font?: Partial<TerminalFontSettings>;
  theme?: (mode: 'light' | 'dark') => ITheme | undefined;
  subscribeTheme?: (listener: () => void) => () => void;
  openLink?: (url: string, event: MouseEvent) => void;
  layoutClassName?: string;
};

/**
 * A read-only terminal over one output tab. Deliberately not `TerminalView` with a flag: that view's job is to get
 * keystrokes to a pty, and this one has no pty, no input call and no way to start one.
 */
export function OutputView({ sessionId, active, ended, font, theme, subscribeTheme, openLink, layoutClassName }: OutputViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<() => void>(() => undefined);
  // The mount effect runs once per tab and must read the current values, not the first render's.
  const latest = useRef({ font, theme, openLink });
  latest.current = { font, theme, openLink };

  useEffect(() => {
    const container = containerRef.current;
    const output = bridge()?.terminal?.output;
    if (!container || !output) return undefined;
    const term = new Terminal({
      ...terminalFontOptions(latest.current.font ?? {}),
      disableStdin: true,
      cursorBlink: false,
      cursorInactiveStyle: 'none',
      convertEol: true,
      customGlyphs: true,
      scrollback: 10_000,
      allowProposedApi: true,
    });
    enableUnicode11(term);
    // App chords and copy work; nothing typed goes anywhere.
    term.attachCustomKeyEventHandler((event) => !shouldEscapeTerminal(event));
    const fit = new FitAddon();
    term.loadAddon(fit);
    const links = attachTerminalLinks(term, (url, event) => latest.current.openLink?.(url, event));
    let stop: (() => void) | null = null;

    const applyTheme = (): void => {
      const dark = document.documentElement.classList.contains('dark');
      term.options.theme = {
        ...(latest.current.theme?.(dark ? 'dark' : 'light') ?? (dark ? DARK_THEME : LIGHT_THEME)),
      };
    };
    applyTheme();

    // Opened only once the box has a size: xterm cannot measure a 0x0 element (see `terminal-view.tsx`).
    const sync = (): void => {
      if (container.clientWidth === 0 || container.clientHeight === 0) return;
      if (!stop) {
        term.open(container);
        termRef.current = term;
      }
      try {
        fit.fit();
      } catch {
        // The box stopped being measurable mid-fit; the next resize tries again.
      }
      stop ??= followOutput(output, sessionId, (text) => term.write(text));
    };
    fitRef.current = sync;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    });
    observer.observe(container);
    sync();
    const modeObserver = new MutationObserver(applyTheme);
    modeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    const offTheme = subscribeTheme?.(applyTheme);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      modeObserver.disconnect();
      offTheme?.();
      stop?.();
      links.dispose();
      term.dispose();
      termRef.current = null;
    };
    // One terminal per tab; everything else is read through `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  const { fontFamily, fontSize, lineHeight } = font ?? {};
  useEffect(() => {
    if (!termRef.current) return;
    Object.assign(termRef.current.options, terminalFontOptions(latest.current.font ?? {}));
    fitRef.current();
  }, [fontFamily, fontSize, lineHeight]);

  return (
    <div className={`${layoutClassName ?? 'h-full w-full'} flex flex-col ${active ? '' : 'invisible'}`} aria-hidden={!active} data-output-view={sessionId}>
      <div className="min-h-0 flex-1 p-1">
        <div ref={containerRef} className="h-full w-full" />
      </div>
      <p role="status" className="flex h-7 shrink-0 items-center gap-2 border-t border-border px-3 text-xs text-muted-foreground">
        <LuEye aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">
          {ended === null
            ? 'Running. Read only: closing this tab does not stop the action.'
            : ended.ok
              ? 'Finished. Read only.'
              : 'Did not finish. Read only.'}
        </span>
      </p>
    </div>
  );
}
