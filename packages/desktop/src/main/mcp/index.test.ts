import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createMcpStore } from '../mcp-store';
import {
  getMcpAllowGateDecide,
  getMcpAllowMusic,
  getMcpAllowCompanionSettings,
  getMcpAllowUi,
  getMcpServerHandle,
  getMcpStatus,
  registerMcpServer,
  resetMcpServerStateForTests,
  setMcpAllowGateDecide,
  setMcpAllowMusic,
  setMcpAllowCompanionSettings,
  setMcpAllowSettings,
  getMcpAllowSettings,
  setMcpAllowUi,
  setMcpEnabled,
} from './index';

let dirs: string[] = [];

const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'mstudio-mcp-index-'));
  dirs.push(dir);
  return dir;
};

afterEach(async () => {
  const handle = getMcpServerHandle();
  if (handle) await handle.close();
  resetMcpServerStateForTests();
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

describe('registerMcpServer', () => {
  it('does not bind a socket while the store says disabled (the default)', async () => {
    const handle = await registerMcpServer({
      userDataDir: tempDir(),
      appVersion: '0.0.0-test',
      buildId: 'test',
      isPackaged: false,
    });
    expect(handle).toBeNull();
    expect(getMcpStatus()).toMatchObject({ enabled: false, running: false, socketPath: null });
  });

  it('binds a socket when the store says enabled', async () => {
    const userDataDir = tempDir();
    await createMcpStore(userDataDir).save({ version: 11, enabled: true, allowUi: false, allowGateDecide: false, allowModels: false, allowGames: false, allowTerrains: false, allowSprites: false, allowMaps: false, allowMusic: false, allowCompanionSettings: false, allowSettings: false });

    const handle = await registerMcpServer({
      userDataDir,
      appVersion: '0.0.0-test',
      buildId: 'test',
      isPackaged: false,
    });
    expect(handle).not.toBeNull();
    expect(getMcpStatus()).toMatchObject({ enabled: true, running: true, socketPath: handle?.socketPath });
  });

  it('loads allowUi from the store too, alongside enabled', async () => {
    const userDataDir = tempDir();
    await createMcpStore(userDataDir).save({ version: 11, enabled: false, allowUi: true, allowGateDecide: false, allowModels: false, allowGames: false, allowTerrains: false, allowSprites: false, allowMaps: false, allowMusic: false, allowCompanionSettings: false, allowSettings: false });

    await registerMcpServer({
      userDataDir,
      appVersion: '0.0.0-test',
      buildId: 'test',
      isPackaged: false,
    });
    expect(getMcpAllowUi()).toBe(true);
    expect(getMcpStatus().allowUi).toBe(true);
  });
});

describe('setMcpEnabled', () => {
  it('persists before acting, and starts the server live with no restart', async () => {
    const userDataDir = tempDir();
    const handle = await registerMcpServer({
      userDataDir,
      appVersion: '0.0.0-test',
      buildId: 'test',
      isPackaged: false,
    });
    expect(handle).toBeNull(); // off by default

    const result = await setMcpEnabled(true);
    expect(result.ok).toBe(true);
    expect(result.ok && result.status.running).toBe(true);
    expect(getMcpServerHandle()).not.toBeNull();

    // Persisted, not just in memory.
    expect(await createMcpStore(userDataDir).load()).toEqual({
      version: 11,
      enabled: true,
      allowUi: false,
      allowGateDecide: false, allowModels: false, allowGames: false, allowTerrains: false, allowSprites: false, allowMaps: false, allowMusic: false, allowCompanionSettings: false, allowSettings: false,
    });
  });

  it('stops the server live when turned off, and persists the flag', async () => {
    const userDataDir = tempDir();
    await createMcpStore(userDataDir).save({ version: 11, enabled: true, allowUi: false, allowGateDecide: false, allowModels: false, allowGames: false, allowTerrains: false, allowSprites: false, allowMaps: false, allowMusic: false, allowCompanionSettings: false, allowSettings: false });
    await registerMcpServer({
      userDataDir,
      appVersion: '0.0.0-test',
      buildId: 'test',
      isPackaged: false,
    });
    expect(getMcpServerHandle()).not.toBeNull();

    const result = await setMcpEnabled(false);
    expect(result.ok).toBe(true);
    expect(result.ok && result.status.running).toBe(false);
    expect(getMcpServerHandle()).toBeNull();
    expect(await createMcpStore(userDataDir).load()).toEqual({
      version: 11,
      enabled: false,
      allowUi: false,
      allowGateDecide: false, allowModels: false, allowGames: false, allowTerrains: false, allowSprites: false, allowMaps: false, allowMusic: false, allowCompanionSettings: false, allowSettings: false,
    });
  });

  it('preserves allowUi when only the enabled flag changes', async () => {
    const userDataDir = tempDir();
    await createMcpStore(userDataDir).save({ version: 11, enabled: false, allowUi: true, allowGateDecide: false, allowModels: false, allowGames: false, allowTerrains: false, allowSprites: false, allowMaps: false, allowMusic: false, allowCompanionSettings: false, allowSettings: false });
    await registerMcpServer({
      userDataDir,
      appVersion: '0.0.0-test',
      buildId: 'test',
      isPackaged: false,
    });

    await setMcpEnabled(true);
    expect(await createMcpStore(userDataDir).load()).toEqual({
      version: 11,
      enabled: true,
      allowUi: true,
      allowGateDecide: false, allowModels: false, allowGames: false, allowTerrains: false, allowSprites: false, allowMaps: false, allowMusic: false, allowCompanionSettings: false, allowSettings: false,
    });
  });

  it('answers ok:false without touching bootOpts before registerMcpServer has run', async () => {
    const result = await setMcpEnabled(true);
    expect(result.ok).toBe(false);
  });
});

describe('setMcpAllowUi', () => {
  it('persists the flag and never touches the socket', async () => {
    const userDataDir = tempDir();
    const handle = await registerMcpServer({
      userDataDir,
      appVersion: '0.0.0-test',
      buildId: 'test',
      isPackaged: false,
    });
    expect(handle).toBeNull(); // enabled is still off

    const result = await setMcpAllowUi(true);
    expect(result.ok).toBe(true);
    expect(result.ok && result.status.allowUi).toBe(true);
    expect(getMcpAllowUi()).toBe(true);
    expect(getMcpServerHandle()).toBeNull(); // allowUi never starts the server

    expect(await createMcpStore(userDataDir).load()).toEqual({
      version: 11,
      enabled: false,
      allowUi: true,
      allowGateDecide: false, allowModels: false, allowGames: false, allowTerrains: false, allowSprites: false, allowMaps: false, allowMusic: false, allowCompanionSettings: false, allowSettings: false,
    });
  });

  it('preserves enabled when only allowUi changes', async () => {
    const userDataDir = tempDir();
    await createMcpStore(userDataDir).save({ version: 11, enabled: true, allowUi: false, allowGateDecide: false, allowModels: false, allowGames: false, allowTerrains: false, allowSprites: false, allowMaps: false, allowMusic: false, allowCompanionSettings: false, allowSettings: false });
    await registerMcpServer({
      userDataDir,
      appVersion: '0.0.0-test',
      buildId: 'test',
      isPackaged: false,
    });

    await setMcpAllowUi(true);
    expect(await createMcpStore(userDataDir).load()).toEqual({
      version: 11,
      enabled: true,
      allowUi: true,
      allowGateDecide: false, allowModels: false, allowGames: false, allowTerrains: false, allowSprites: false, allowMaps: false, allowMusic: false, allowCompanionSettings: false, allowSettings: false,
    });
  });

  it('answers ok:false before registerMcpServer has run', async () => {
    const result = await setMcpAllowUi(true);
    expect(result.ok).toBe(false);
  });
});

describe('setMcpAllowMusic (Phase 101 Theme H)', () => {
  it('is off by default, persists, never starts the socket, and preserves the other switches', async () => {
    const userDataDir = tempDir();
    await createMcpStore(userDataDir).save({ version: 11, enabled: false, allowUi: true, allowGateDecide: false, allowModels: false, allowGames: false, allowTerrains: false, allowSprites: false, allowMaps: true, allowMusic: false, allowCompanionSettings: false, allowSettings: false });
    await registerMcpServer({ userDataDir, appVersion: '0.0.0-test', buildId: 'test', isPackaged: false });
    expect(getMcpAllowMusic()).toBe(false);

    const result = await setMcpAllowMusic(true);
    expect(result.ok && result.status.allowMusic).toBe(true);
    expect(getMcpServerHandle()).toBeNull();
    expect(await createMcpStore(userDataDir).load()).toMatchObject({ version: 11, allowUi: true, allowMaps: true, allowMusic: true, allowCompanionSettings: false, allowSettings: false });
    expect(await getMcpStatus()).toMatchObject({ allowMusic: true, allowCompanionSettings: false, allowSettings: false });
  });
});

describe('setMcpAllowCompanionSettings (Phase 109 Theme D)', () => {
  it('is off by default, persists, never starts the socket, and preserves the other switches', async () => {
    const userDataDir = tempDir();
    await createMcpStore(userDataDir).save({ version: 11, enabled: false, allowUi: true, allowGateDecide: false, allowModels: false, allowGames: false, allowTerrains: false, allowSprites: false, allowMaps: false, allowMusic: true, allowCompanionSettings: false, allowSettings: false });
    await registerMcpServer({ userDataDir, appVersion: '0.0.0-test', buildId: 'test', isPackaged: false });
    expect(getMcpAllowCompanionSettings()).toBe(false);

    const result = await setMcpAllowCompanionSettings(true);
    expect(result.ok && result.status.allowCompanionSettings).toBe(true);
    expect(getMcpServerHandle()).toBeNull();
    expect(await createMcpStore(userDataDir).load()).toMatchObject({ version: 11, allowUi: true, allowMusic: true, allowCompanionSettings: true, allowSettings: false });
    expect(getMcpStatus()).toMatchObject({ allowMusic: true, allowCompanionSettings: true, allowSettings: false });

    // Flipping another switch afterwards keeps this one.
    await setMcpAllowMusic(false);
    expect(await createMcpStore(userDataDir).load()).toMatchObject({ allowMusic: false, allowCompanionSettings: true, allowSettings: false });
  });
});

describe('setMcpAllowSettings (Phase 114 Theme E)', () => {
  it('loads a version-10 profile off, persists as version 11, never starts the socket, keeps the companion switch apart', async () => {
    const userDataDir = tempDir();
    writeFileSync(
      join(userDataDir, 'mcp.json'),
      JSON.stringify({ version: 10, enabled: false, allowUi: true, allowGateDecide: false, allowModels: false, allowGames: false, allowTerrains: false, allowSprites: false, allowMaps: false, allowMusic: false, allowCompanionSettings: true }),
    );
    await registerMcpServer({ userDataDir, appVersion: '0.0.0-test', buildId: 'test', isPackaged: false });
    expect(getMcpAllowSettings()).toBe(false);
    expect(getMcpStatus()).toMatchObject({ allowCompanionSettings: true, allowSettings: false });

    const result = await setMcpAllowSettings(true);
    expect(result.ok && result.status.allowSettings).toBe(true);
    expect(getMcpServerHandle()).toBeNull();
    expect(await createMcpStore(userDataDir).load()).toMatchObject({ version: 11, allowUi: true, allowCompanionSettings: true, allowSettings: true });

    await setMcpAllowCompanionSettings(false);
    expect(await createMcpStore(userDataDir).load()).toMatchObject({ allowCompanionSettings: false, allowSettings: true });
  });
});

describe('setMcpAllowGateDecide', () => {
  it('persists the flag and never touches the socket', async () => {
    const userDataDir = tempDir();
    const handle = await registerMcpServer({
      userDataDir,
      appVersion: '0.0.0-test',
      buildId: 'test',
      isPackaged: false,
    });
    expect(handle).toBeNull(); // enabled is still off

    const result = await setMcpAllowGateDecide(true);
    expect(result.ok).toBe(true);
    expect(result.ok && result.status.allowGateDecide).toBe(true);
    expect(getMcpAllowGateDecide()).toBe(true);
    expect(getMcpServerHandle()).toBeNull(); // allowGateDecide never starts the server

    expect(await createMcpStore(userDataDir).load()).toEqual({
      version: 11,
      enabled: false,
      allowUi: false,
      allowGateDecide: true, allowModels: false, allowGames: false, allowTerrains: false, allowSprites: false, allowMaps: false, allowMusic: false, allowCompanionSettings: false, allowSettings: false,
    });
  });

  it('preserves enabled and allowUi when only allowGateDecide changes', async () => {
    const userDataDir = tempDir();
    await createMcpStore(userDataDir).save({ version: 11, enabled: true, allowUi: true, allowGateDecide: false, allowModels: false, allowGames: false, allowTerrains: false, allowSprites: false, allowMaps: false, allowMusic: false, allowCompanionSettings: false, allowSettings: false });
    await registerMcpServer({
      userDataDir,
      appVersion: '0.0.0-test',
      buildId: 'test',
      isPackaged: false,
    });

    await setMcpAllowGateDecide(true);
    expect(await createMcpStore(userDataDir).load()).toEqual({
      version: 11,
      enabled: true,
      allowUi: true,
      allowGateDecide: true, allowModels: false, allowGames: false, allowTerrains: false, allowSprites: false, allowMaps: false, allowMusic: false, allowCompanionSettings: false, allowSettings: false,
    });
  });

  it('answers ok:false before registerMcpServer has run', async () => {
    const result = await setMcpAllowGateDecide(true);
    expect(result.ok).toBe(false);
  });
});
