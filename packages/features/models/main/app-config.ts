import { execFile } from 'node:child_process';
import { access, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { homedir, totalmem, userInfo } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';

import type { OllamaAppConfig, OllamaAppState } from '@midnite/studio-shared';

/**
 * The Ollama desktop app's own settings, read and written where the app keeps
 * them: one row in its `db.sqlite`, plus `disable_ollama_cloud` in
 * `~/.ollama/server.json`.
 *
 * Environment variables (`launchctl setenv OLLAMA_HOST …`) are the documented
 * route, but they are gone after a reboot and the app's own values override
 * them, so a toggle here would silently stop applying. The database is not a
 * documented interface, hence the guards: only columns that exist are used, a
 * schema without them reads as `unsupported`, and nothing is written while the
 * app is running (it holds these values in memory).
 */
const COLUMNS = ['expose', 'browser', 'models', 'context_length', 'airplane_mode', 'auto_update_enabled'] as const;

type SettingsRow = {
  expose: number;
  browser: number;
  models: string;
  context_length: number;
  airplane_mode: number;
  auto_update_enabled: number;
};

export type OllamaAppDeps = {
  home: string;
  /** Where Ollama.app may be, in order. */
  appPaths: readonly string[];
  isRunning: () => Promise<boolean>;
  /** Ask the app to quit; it may take a moment to go. */
  quit: () => Promise<void>;
  open: (appPath: string) => Promise<void>;
  sleep: (ms: number) => Promise<void>;
  /** This Mac's memory, in bytes. */
  totalMemory: () => number;
};

function run(file: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 10_000 }, (error) => (error ? reject(error) : resolve()));
  });
}

function defaultDeps(): OllamaAppDeps {
  const home = homedir();
  const uid = String(userInfo().uid);
  return {
    home,
    appPaths: ['/Applications/Ollama.app', join(home, 'Applications', 'Ollama.app')],
    // `-x Ollama` is the app; its server is the lowercase `ollama`.
    isRunning: () => run('/usr/bin/pgrep', ['-U', uid, '-x', 'Ollama']).then(() => true, () => false),
    // The signal Ollama's own installer uses. An AppleScript quit would raise an Automation permission prompt.
    quit: () => run('/usr/bin/pkill', ['-U', uid, '-x', 'Ollama']).catch(() => undefined),
    open: (appPath) => run('/usr/bin/open', ['-g', '-a', appPath, '--args', 'hidden']),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    totalMemory: totalmem,
  };
}

const exists = (path: string): Promise<boolean> => access(path).then(() => true, () => false);

const dbPath = (home: string): string => join(home, 'Library', 'Application Support', 'Ollama', 'db.sqlite');
const serverJsonPath = (home: string): string => join(home, '.ollama', 'server.json');
const defaultModelsDir = (home: string): string => join(home, '.ollama', 'models');

async function withDatabase<T>(
  home: string,
  readOnly: boolean,
  query: (db: import('node:sqlite').DatabaseSync) => T,
): Promise<T> {
  // Loaded on demand: only a Mac with the Ollama app ever needs it.
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(dbPath(home), { readOnly });
  try {
    db.exec('PRAGMA busy_timeout = 2000');
    return query(db);
  } finally {
    db.close();
  }
}

/** The settings row, or `null` when this Ollama's schema is not one we know. */
async function readRow(home: string): Promise<SettingsRow | null> {
  try {
    return await withDatabase(home, true, (db) => {
      const row = db.prepare(`SELECT ${COLUMNS.join(', ')} FROM settings WHERE id = 1`).get();
      return (row as SettingsRow | undefined) ?? null;
    });
  } catch {
    return null;
  }
}

/** `server.json` as an object; `{}` when absent. Throws on unreadable JSON, so a write never clobbers it. */
async function readServerJson(home: string): Promise<Record<string, unknown>> {
  let text: string;
  try {
    text = await readFile(serverJsonPath(home), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
  if (text.trim() === '') return {};
  const value: unknown = JSON.parse(text);
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('~/.ollama/server.json is not a JSON object; fix or remove it first.');
  }
  return value as Record<string, unknown>;
}

/**
 * Ollama's Auto context follows GPU memory: 4k below 24 GiB, 32k below 48 GiB,
 * 256k from there (docs.ollama.com/context-length). A Mac's GPU gets only part
 * of its RAM (about three quarters), so under 64 GiB of RAM it never passes 32k.
 * At 64 GiB and above the answer depends on the exact share, so none is given.
 */
function autoContextCeiling(totalMemory: number): { autoContextCeiling?: number } {
  return totalMemory < 64 * 1024 ** 3 ? { autoContextCeiling: 32768 } : {};
}

async function findApp(deps: OllamaAppDeps): Promise<string | null> {
  for (const path of deps.appPaths) if (await exists(path)) return path;
  return null;
}

export async function readOllamaAppState(deps: OllamaAppDeps = defaultDeps()): Promise<OllamaAppState> {
  if (!(await findApp(deps))) {
    return { installed: false, running: false, config: null, reason: 'not-installed' };
  }
  const running = await deps.isRunning();
  if (!(await exists(dbPath(deps.home)))) {
    return { installed: true, running, config: null, reason: 'not-started' };
  }
  const row = await readRow(deps.home);
  if (!row) return { installed: true, running, config: null, reason: 'unsupported' };

  const server = await readServerJson(deps.home).catch((): Record<string, unknown> => ({}));
  const cloudFlag = server['disable_ollama_cloud'];
  const config: OllamaAppConfig = {
    exposeToNetwork: Boolean(row.expose),
    allowBrowserOrigins: Boolean(row.browser),
    // The app fills in its own default path, which is still "the default" to the user.
    modelsDir: row.models === '' || row.models === defaultModelsDir(deps.home) ? null : row.models,
    contextLength: row.context_length > 0 ? row.context_length : null,
    // server.json is what the server reads; the column is only its predecessor.
    cloudDisabled: typeof cloudFlag === 'boolean' ? cloudFlag : Boolean(row.airplane_mode),
    autoUpdate: Boolean(row.auto_update_enabled),
  };
  return { installed: true, running, config, reason: null, ...autoContextCeiling(deps.totalMemory()) };
}

async function writeConfig(home: string, patch: Partial<OllamaAppConfig>): Promise<void> {
  if (patch.cloudDisabled !== undefined) {
    const next = { ...(await readServerJson(home)), disable_ollama_cloud: patch.cloudDisabled };
    const file = serverJsonPath(home);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(`${file}.midnite-tmp`, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
    await rename(`${file}.midnite-tmp`, file);
  }
  const values: Partial<SettingsRow> = {
    ...(patch.exposeToNetwork === undefined ? {} : { expose: Number(patch.exposeToNetwork) }),
    ...(patch.allowBrowserOrigins === undefined ? {} : { browser: Number(patch.allowBrowserOrigins) }),
    ...(patch.modelsDir === undefined ? {} : { models: patch.modelsDir ?? '' }),
    ...(patch.contextLength === undefined ? {} : { context_length: patch.contextLength ?? 0 }),
    ...(patch.cloudDisabled === undefined ? {} : { airplane_mode: Number(patch.cloudDisabled) }),
    ...(patch.autoUpdate === undefined ? {} : { auto_update_enabled: Number(patch.autoUpdate) }),
  };
  const columns = COLUMNS.filter((column) => values[column] !== undefined);
  if (columns.length === 0) return;
  await withDatabase(home, false, (db) => {
    db.prepare(`UPDATE settings SET ${columns.map((column) => `${column} = ?`).join(', ')} WHERE id = 1`).run(
      ...columns.map((column) => values[column] as string | number),
    );
  });
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Apply `patch`, one call at a time. A running app is quit first and reopened
 * after, whether or not the write worked; a stopped one stays stopped.
 */
export function applyOllamaAppConfig(
  patch: Partial<OllamaAppConfig>,
  deps: OllamaAppDeps = defaultDeps(),
): Promise<OllamaAppState> {
  const result = queue.then(() => apply(patch, deps));
  queue = result.catch(() => undefined);
  return result;
}

async function apply(patch: Partial<OllamaAppConfig>, deps: OllamaAppDeps): Promise<OllamaAppState> {
  const appPath = await findApp(deps);
  const before = await readOllamaAppState(deps);
  if (!appPath || !before.config) {
    throw new Error("The Ollama app's settings can't be changed until it is installed and has been opened once.");
  }
  // Everything that can be refused is refused before the app is touched.
  if (patch.modelsDir) {
    const isDirectory =
      isAbsolute(patch.modelsDir) && (await stat(patch.modelsDir).then((s) => s.isDirectory(), () => false));
    if (!isDirectory) throw new Error(`Not a folder: ${patch.modelsDir}`);
  }
  if (patch.cloudDisabled !== undefined) await readServerJson(deps.home);

  if (before.running) {
    await deps.quit();
    let gone = false;
    for (let attempt = 0; attempt < 40 && !gone; attempt += 1) {
      gone = !(await deps.isRunning());
      if (!gone) await deps.sleep(250);
    }
    if (!gone) throw new Error('Ollama did not quit, so nothing was changed. Quit it yourself and try again.');
  }
  try {
    await writeConfig(deps.home, patch);
  } finally {
    if (before.running) await deps.open(appPath);
  }
  return { ...(await readOllamaAppState(deps)), running: before.running };
}
