import { watch, type FSWatcher } from 'node:fs';

/**
 * One `runs:changed` ping for four ledgers (Phase 94 Theme D). The loop ledger already announces its
 * own changes; the council, workflow and session-history files are watched by name in the directory
 * that holds them, so no feature had to learn about Runs. Bursts (a workflow settles node after node)
 * collapse into one ping.
 */
export type RunsChangeFeed = {
  /** Call when a ledger that announces itself (the loop runs) changed. */
  notify: () => void;
  close: () => void;
};

export function createRunsChangeFeed(options: {
  directory: string;
  files: readonly string[];
  emit: () => void;
  debounceMs?: number;
  watchDirectory?: (directory: string, onChange: (file: string | null) => void) => { close: () => void } | null;
}): RunsChangeFeed {
  const debounceMs = options.debounceMs ?? 250;
  const files = new Set(options.files);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  const notify = () => {
    if (closed || timer) return;
    timer = setTimeout(() => {
      timer = null;
      if (!closed) options.emit();
    }, debounceMs);
  };

  const watchDirectory =
    options.watchDirectory ??
    ((directory, onChange) => {
      try {
        const watcher: FSWatcher = watch(directory, (_event, file) => onChange(file === null ? null : String(file)));
        // A watcher that errors (the directory went away) just stops pinging; the list still reads on demand.
        watcher.on('error', () => watcher.close());
        return watcher;
      } catch {
        return null;
      }
    });

  const watcher = watchDirectory(options.directory, (file) => {
    if (file === null || files.has(file)) notify();
  });

  return {
    notify,
    close: () => {
      closed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      watcher?.close();
    },
  };
}
