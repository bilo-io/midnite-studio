// @vitest-environment node
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { applyOllamaAppConfig, readOllamaAppState, type OllamaAppDeps } from './app-config';

/** The columns of Ollama 0.40's own `settings` table this feature touches, plus one it must leave alone. */
const SCHEMA = `CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  device_id TEXT NOT NULL DEFAULT '',
  expose BOOLEAN NOT NULL DEFAULT 0,
  browser BOOLEAN NOT NULL DEFAULT 0,
  models TEXT NOT NULL DEFAULT '',
  context_length INTEGER NOT NULL DEFAULT 0,
  airplane_mode BOOLEAN NOT NULL DEFAULT 0,
  auto_update_enabled BOOLEAN NOT NULL DEFAULT 1
); INSERT INTO settings (id, device_id) VALUES (1, 'device-1');`;

let home: string;
let events: string[];
let running: boolean;
let deps: OllamaAppDeps;

const dbFile = () => join(home, 'Library', 'Application Support', 'Ollama', 'db.sqlite');
const serverJson = () => join(home, '.ollama', 'server.json');

async function seedDatabase(schema = SCHEMA) {
  await mkdir(join(dbFile(), '..'), { recursive: true });
  const db = new DatabaseSync(dbFile());
  db.exec(schema);
  db.close();
}

function row(): Record<string, unknown> {
  const db = new DatabaseSync(dbFile(), { readOnly: true });
  const found = db.prepare('SELECT * FROM settings').get() as Record<string, unknown>;
  db.close();
  return found;
}

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'mstudio-ollama-app-'));
  await mkdir(join(home, 'Ollama.app'));
  await mkdir(join(home, '.ollama'));
  events = [];
  running = true;
  deps = {
    home,
    appPaths: [join(home, 'Ollama.app')],
    isRunning: async () => running,
    quit: async () => {
      events.push('quit');
      running = false;
    },
    open: async () => {
      events.push(`open expose=${String(row()['expose'])}`);
      running = true;
    },
    sleep: async () => {},
    totalMemory: () => 24 * 1024 ** 3,
  };
});

afterEach(() => rm(home, { recursive: true, force: true }));

describe('readOllamaAppState', () => {
  it('gives the most Auto context can reach, only where the Mac is small enough to be sure', async () => {
    await seedDatabase();
    expect((await readOllamaAppState(deps)).autoContextCeiling).toBe(32768);
    const large = await readOllamaAppState({ ...deps, totalMemory: () => 64 * 1024 ** 3 });
    expect(large.autoContextCeiling).toBeUndefined();
  });

  it('tells not installed, never opened and an unknown schema apart', async () => {
    expect(await readOllamaAppState({ ...deps, appPaths: [] })).toMatchObject({ installed: false, reason: 'not-installed' });
    expect(await readOllamaAppState(deps)).toMatchObject({ installed: true, config: null, reason: 'not-started' });
    await seedDatabase('CREATE TABLE settings (id INTEGER PRIMARY KEY); INSERT INTO settings VALUES (1);');
    expect(await readOllamaAppState(deps)).toMatchObject({ installed: true, config: null, reason: 'unsupported' });
  });

  it('reads defaults as unset, including the default folder spelled out', async () => {
    await seedDatabase();
    const db = new DatabaseSync(dbFile());
    db.prepare('UPDATE settings SET models = ?').run(join(home, '.ollama', 'models'));
    db.close();
    expect((await readOllamaAppState(deps)).config).toEqual({
      exposeToNetwork: false,
      allowBrowserOrigins: false,
      modelsDir: null,
      contextLength: null,
      cloudDisabled: false,
      autoUpdate: true,
    });
  });
});

describe('applyOllamaAppConfig', () => {
  it('quits, writes, then reopens a running app, and touches only what was asked', async () => {
    await seedDatabase();
    await writeFile(serverJson(), '{"other": 1}');
    const next = await applyOllamaAppConfig(
      { exposeToNetwork: true, contextLength: 65536, cloudDisabled: true, modelsDir: home },
      deps,
    );
    expect(events).toEqual(['quit', 'open expose=1']);
    expect(next.config).toMatchObject({ exposeToNetwork: true, contextLength: 65536, cloudDisabled: true, modelsDir: home });
    expect(row()).toMatchObject({ device_id: 'device-1', browser: 0, auto_update_enabled: 1 });
    expect(JSON.parse(await readFile(serverJson(), 'utf8'))).toEqual({ other: 1, disable_ollama_cloud: true });
  });

  it('leaves a stopped app stopped', async () => {
    await seedDatabase();
    running = false;
    expect((await applyOllamaAppConfig({ autoUpdate: false }, deps)).config?.autoUpdate).toBe(false);
    expect(events).toEqual([]);
  });

  it('writes nothing when the app will not quit', async () => {
    await seedDatabase();
    deps.quit = async () => {};
    await expect(applyOllamaAppConfig({ exposeToNetwork: true }, deps)).rejects.toThrow(/did not quit/);
    expect(row()['expose']).toBe(0);
  });

  it('refuses a bad folder or an unreadable server.json before quitting the app', async () => {
    await seedDatabase();
    await expect(applyOllamaAppConfig({ modelsDir: join(home, 'nope') }, deps)).rejects.toThrow(/Not a folder/);
    await writeFile(serverJson(), '{broken');
    await expect(applyOllamaAppConfig({ cloudDisabled: true }, deps)).rejects.toThrow();
    expect(events).toEqual([]);
    expect(await readFile(serverJson(), 'utf8')).toBe('{broken');
  });
});
