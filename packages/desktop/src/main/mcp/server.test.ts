import { mkdtempSync, rmSync, statSync } from 'node:fs';
import * as net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MCP_MAX_REQUEST_BYTES, type McpRequest, type McpResponse } from '@midnite/studio-shared';
import type { BrowserWindow } from 'electron';
import { afterEach, describe, expect, it } from 'vitest';

import { createMcpToolListing, installedAppsFromIds } from '@midnite/studio-runtime';
import { readSocketToken } from '@midnite/studio-runtime/security/socket-token';

import { createFrameDecoder, encodeJsonFrame } from '../../broker/protocol';
import { resetRegistry } from '../repo-registry';
import { configureUiBridge, resetUiBridgeForTests, resolveUiReply } from '@midnite/studio-feature-companion/main/ui-bridge';
import { getMcpCallLog, resetMcpCallLog } from './audit';
import { MCP_MAX_CONNECTIONS, startMcpServer, type McpServerHandle } from './server';
import { MCP_TOOL_MANIFESTS } from './tool-manifests';

let dirs: string[] = [];
let handles: McpServerHandle[] = [];

const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'mstudio-mcp-server-'));
  dirs.push(dir);
  return dir;
};

afterEach(async () => {
  await Promise.all(handles.map((h) => h.close()));
  handles = [];
  resetRegistry();
  resetUiBridgeForTests();
  resetMcpCallLog();
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

async function boot(): Promise<McpServerHandle> {
  const result = await startMcpServer({
    userDataDir: tempDir(),
    appVersion: '0.0.0-test',
    buildId: 'test',
    isPackaged: false,
  });
  if (!result.ok) throw new Error(result.message);
  handles.push(result.handle);
  return result.handle;
}

/** One raw connection to a real socket, decoding frames as they arrive. */
function connect(socketPath: string, authenticate = true): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(socketPath);
    socket.once('connect', () => {
      // Phase 115 Theme E: the first frame is the token from the file beside the socket.
      const token = readSocketToken(socketPath);
      if (authenticate && token !== null) socket.write(encodeJsonFrame({ auth: token }));
      resolve(socket);
    });
    socket.once('error', reject);
  });
}

/** Send one raw frame and wait for the first response frame back. */
function call(socket: net.Socket, request: McpRequest): Promise<McpResponse> {
  return new Promise((resolve, reject) => {
    const decoder = createFrameDecoder(MCP_MAX_REQUEST_BYTES);
    const onData = (chunk: Buffer): void => {
      try {
        const frames = decoder.push(chunk);
        for (const frame of frames) {
          if (frame.type === 0x00) {
            socket.off('data', onData);
            resolve(frame.message as unknown as McpResponse);
            return;
          }
        }
      } catch (err) {
        reject(err);
      }
    };
    socket.on('data', onData);
    socket.write(encodeJsonFrame(request));
  });
}

describe('startMcpServer', () => {
  it('binds a socket with 0o600 permissions', async () => {
    const handle = await boot();
    const mode = statSync(handle.socketPath).mode & 0o777;
    expect(mode).toBe(0o600);
  });

  it('answers a real tool call over the socket', async () => {
    const handle = await boot();
    const socket = await connect(handle.socketPath);
    const response = await call(socket, { id: '1', tool: 'repo.list', input: {} });
    expect(response).toEqual({ id: '1', ok: true, value: [], provenance: { origin: 'mcp-result', ref: 'repo.list', trust: 'untrusted' } });
    socket.destroy();
  });

  /**
   * Phase 81 Theme F — the audit ring's own rule for `ui.*` calls
   * (`server.ts`'s `auditRepoPath`, unedited by this theme): every existing
   * tool's input is `McpRepoTarget` or extends it, and `ui.state`'s is
   * `z.object({})`, so the same "read whatever `input.repoPath` is, else
   * `''`" logic already yields the empty string for it with no code change.
   * A fake main window answers the round trip so the call itself succeeds,
   * proving both halves at once: the real socket → dispatch → `ui-bridge.ts`
   * → (fake) renderer → reply path, and the audit entry it leaves behind.
   */
  it('answers a ui.state call over the socket, and audits it with repoPath: \'\'', async () => {
    const handle = await boot();
    const socket = await connect(handle.socketPath);

    const sent: Array<{ id: string }> = [];
    const fakeWindow = {
      isDestroyed: () => false,
      webContents: {
        send: (_channel: string, payload: { id: string }) => {
          sent.push(payload);
          resolveUiReply(payload.id, {
            ok: true,
            value: {
              did: 'state',
              activeView: 'graph',
              settingsPage: null,
              detached: [],
              repoPath: null,
              locked: false,
            },
          });
        },
      },
    };
    configureUiBridge(() => fakeWindow as unknown as BrowserWindow);

    const response = await call(socket, { id: '1', tool: 'ui.state', input: {} });
    expect(response).toEqual({
      id: '1',
      ok: true,
      provenance: { origin: 'mcp-result', ref: 'ui.state', trust: 'untrusted' },
      value: {
        activeView: 'graph',
        settingsPage: null,
        detached: [],
        repoPath: null,
        locked: false,
        uiToolsEnabled: false,
      lastRevealed: null,
      },
    });
    expect(sent).toHaveLength(1);

    const entry = (await getMcpCallLog()).find((call) => call.tool === 'ui.state');
    expect(entry).toMatchObject({ tool: 'ui.state', repoPath: '', ok: true });
    socket.destroy();
  });

  it('answers an unknown tool id with the error arm, and keeps the socket open', async () => {
    const handle = await boot();
    const socket = await connect(handle.socketPath);
    const response = await call(socket, { id: '1', tool: 'not.a.real.tool', input: {} });
    expect(response.ok).toBe(false);
    expect(response.ok === false && response.kind).toBe('error');

    // The socket survived: a second call on the same connection still answers.
    const second = await call(socket, { id: '2', tool: 'repo.list', input: {} });
    expect(second).toEqual({ id: '2', ok: true, value: [], provenance: { origin: 'mcp-result', ref: 'repo.list', trust: 'untrusted' } });
    socket.destroy();
  });

  it('drops a connection that sends no token, without replying (Phase 115 Theme E)', async () => {
    const handle = await boot();
    const socket = await connect(handle.socketPath, false);
    const heard: Buffer[] = [];
    socket.on('data', (c: Buffer) => heard.push(c));
    const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()));
    socket.write(encodeJsonFrame({ id: '1', tool: 'repo.list', input: {} }));
    await closed;
    expect(heard).toEqual([]);
  });

  it('refuses an oversized request and keeps the socket open', async () => {
    const handle = await boot();
    const socket = await connect(handle.socketPath);
    // Let the auth frame land on its own: an oversized frame in the same chunk resets the decoder and drops it.
    await new Promise((r) => setTimeout(r, 50));

    const oversized = encodeJsonFrame({
      id: '1',
      tool: 'repo.list',
      input: { huge: 'x'.repeat(MCP_MAX_REQUEST_BYTES + 1) },
    });
    const response = await new Promise<McpResponse>((resolve, reject) => {
      const decoder = createFrameDecoder(MCP_MAX_REQUEST_BYTES);
      socket.once('data', (chunk) => {
        try {
          const frames = decoder.push(chunk);
          const first = frames[0];
          if (first?.type === 0x00) resolve(first.message as unknown as McpResponse);
          else reject(new Error('no frame decoded'));
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
      socket.write(oversized);
    });

    expect(response.ok).toBe(false);
    expect(response.ok === false && response.kind).toBe('refused');

    // Still open: an ordinary call right after still answers.
    const second = await call(socket, { id: '2', tool: 'repo.list', input: {} });
    expect(second).toEqual({ id: '2', ok: true, value: [], provenance: { origin: 'mcp-result', ref: 'repo.list', trust: 'untrusted' } });
    socket.destroy();
  });

  it(`refuses the ${MCP_MAX_CONNECTIONS + 1}th simultaneous connection`, async () => {
    const handle = await boot();
    const open: net.Socket[] = [];
    try {
      for (let i = 0; i < MCP_MAX_CONNECTIONS; i++) {
        open.push(await connect(handle.socketPath));
      }

      // No auth frame: the refusal happens before authentication, and a write to the already-destroyed
      // socket would reset the connection and swallow the refusal.
      const ninth = await connect(handle.socketPath, false);
      const response = await new Promise<McpResponse>((resolve, reject) => {
        const decoder = createFrameDecoder(MCP_MAX_REQUEST_BYTES);
        ninth.once('data', (chunk) => {
          try {
            const frames = decoder.push(chunk);
            const first = frames[0];
            if (first?.type === 0x00) resolve(first.message as unknown as McpResponse);
            else reject(new Error('no frame decoded'));
          } catch (err) {
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        });
        ninth.once('error', () => {
          // A destroyed connection can also surface as a socket error on some
          // platforms before the write is observed — either is the refusal.
        });
      });
      expect(response.ok).toBe(false);
      expect(response.ok === false && response.kind).toBe('refused');
    } finally {
      for (const socket of open) socket.destroy();
    }
  });

  it('close() removes the socket file', async () => {
    const handle = await boot();
    expect(() => statSync(handle.socketPath)).not.toThrow();
    await handle.close();
    expect(() => statSync(handle.socketPath)).toThrow();
    handles = handles.filter((h) => h !== handle);
  });

  it('refuses to bind when the socket path is too long', async () => {
    const dir = tempDir();
    const nested = join(dir, 'a'.repeat(120));
    const result = await startMcpServer({
      userDataDir: nested,
      appVersion: '0.0.0-test',
      buildId: 'test',
      isPackaged: false,
    });
    expect(result.ok).toBe(false);
  });

  /**
   * Phase 99 Theme G — an in-app iterative run's private server: its own socket, its own
   * dispatcher, the same frame/permission/audit code. It answers only what its dispatcher
   * lets through, and an unrelated tool is the dispatcher's refusal, not the app's registry.
   */
  it('serves a private socket through its own dispatcher, audited like any other call', async () => {
    const socketPath = join(tempDir(), 'run.sock');
    const seen: string[] = [];
    const result = await startMcpServer({
      userDataDir: tempDir(),
      appVersion: '0.0.0-test',
      buildId: 'test',
      isPackaged: false,
      socketPath,
      dispatch: async (tool) => {
        seen.push(tool);
        return tool === 'model_get_spec'
          ? { ok: true, value: { hello: 'run' } }
          : { ok: false, kind: 'refused', message: 'This run edits one model.' };
      },
    });
    if (!result.ok) throw new Error(result.message);
    handles.push(result.handle);
    expect(result.handle.socketPath).toBe(socketPath);
    expect(statSync(socketPath).mode & 0o777).toBe(0o600);

    const socket = await connect(socketPath);
    expect(await call(socket, { id: 'a', tool: 'model_get_spec', input: { repoPath: '/r' } })).toEqual({ id: 'a', ok: true, value: { hello: 'run' }, provenance: { origin: 'mcp-result', ref: 'model_get_spec', trust: 'untrusted' } });
    expect(await call(socket, { id: 'b', tool: 'repo.list', input: {} })).toMatchObject({ ok: false, kind: 'refused' });
    socket.destroy();
    expect(seen).toEqual(['model_get_spec', 'repo.list']);
    expect((await getMcpCallLog()).map((c) => [c.tool, c.ok])).toEqual([
      ['repo.list', false],
      ['model_get_spec', true],
    ]);
  });

  it('refuses a tool whose app is not installed, and still serves frame tools (Phase 113 Theme D)', async () => {
    const result = await startMcpServer({
      userDataDir: tempDir(),
      appVersion: '0.0.0-test',
      buildId: 'test',
      isPackaged: false,
      // The server's own manifests: `model_list` is GameDev's because the Model feature's manifest says so.
      listing: createMcpToolListing({ installed: installedAppsFromIds(['coder']), manifests: MCP_TOOL_MANIFESTS }),
    });
    if (!result.ok) throw new Error(result.message);
    handles.push(result.handle);
    const socket = await connect(result.handle.socketPath);
    expect(await call(socket, { id: 'a', tool: 'model_list', input: { repoPath: '/r' } })).toMatchObject({
      ok: false,
      kind: 'refused',
      message: expect.stringContaining('not installed'),
    });
    expect(await call(socket, { id: 'b', tool: 'repo.list', input: {} })).toEqual({ id: 'b', ok: true, value: [], provenance: { origin: 'mcp-result', ref: 'repo.list', trust: 'untrusted' } });
    socket.destroy();
  });
});
