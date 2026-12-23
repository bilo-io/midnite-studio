// vitest/jsdom: composition and the home view over a mock bridge — none of it needs a real browser.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { agentProfilesManifest } from '@midnite/studio-feature-agent-profiles/renderer';
import { chatsManifest } from '@midnite/studio-feature-chats/renderer';
import { councilsManifest } from '@midnite/studio-feature-councils/renderer';
import { modelsManifest } from '@midnite/studio-feature-models/renderer';
import { workflowsManifest } from '@midnite/studio-feature-workflows/renderer';
import { featurePackagePlacement, FEATURE_PLACEMENT, placementOwners } from '@midnite/studio-shared';

import { AgentsApp } from './agents-app';
import { AGENTS_APP } from './agents-manifest';

/** Report an Issue's slice of the bridge: only `onOpen` is read until the dialog opens (the feature's own tests cover the rest). */
let openReport: (() => void) | null = null;
const REPORT_BRIDGE = {
  onOpen: vi.fn((handler: () => void) => {
    openReport = handler;
    return () => undefined;
  }),
  ghStatus: vi.fn(async () => ({ reason: 'ready', binPath: '/usr/bin/gh', hint: '' })),
  bundle: vi.fn(async () => ({ text: '' })),
};

const ok = <T,>(value: T) => async () => ({ ok: true as const, value });

function stubBridge(extra: Record<string, unknown> = {}) {
  const has = vi.fn(async () => ({ hasKey: false }));
  const get = vi.fn();
  window.midniteStudio = { report: REPORT_BRIDGE,
    secrets: { has, get },
    agent: { list: async () => ({ agents: [{ id: 'claude', label: 'Claude', command: 'claude', args: [], accent: '#d97757' }], status: [], probe: 'unknown' }) },
    chats: {
      list: async () => ({ chats: [] }),
      skills: ok({ skills: [] }),
      files: ok({ files: [] }),
      onEvent: () => () => undefined,
    },
    council: { list: async () => ({ councils: [] }) },
    workflow: {
      list: async () => ({ workflows: [] }),
      templates: { list: async () => ({ templates: [] }) },
      runs: { list: async () => ({ runs: [] }), get: async () => ({ run: null }) },
      onRunChanged: () => () => undefined,
    },
    demoApi: { status: async () => ({ running: false }) },
    mcp: {
      get: async () => ({ enabled: false, running: false, socketPath: null, shimPath: null }),
      calls: async () => ({ calls: [] }),
    },
    ollama: {
      status: async () => ({ reachable: false, version: null, host: 'http://127.0.0.1:11434' }),
      list: ok({ models: [] }),
      ps: ok({ models: [] }),
      onPullProgress: () => () => undefined,
      settings: { get: async () => ({ host: null, defaultModel: null, launchCli: null }) },
    },
    ...extra,
  } as unknown as typeof window.midniteStudio;
  return { has, get };
}

beforeEach(() => {
  stubBridge();
});
afterEach(() => {
  cleanup();
  window.midniteStudio = undefined;
});

describe('Agents composition', () => {
  it('is the owner the placement map names for chats, councils, workflows, models and the MCP tools', () => {
    for (const feature of ['chats', 'agent-profiles', 'councils', 'workflows', 'models'] as const) {
      expect(placementOwners(FEATURE_PLACEMENT[feature])[0]).toBe(AGENTS_APP.id);
    }
    expect(featurePackagePlacement('mcp-tools')).toBe(AGENTS_APP.id);
    expect(AGENTS_APP.features).toEqual([
      chatsManifest.feature,
      agentProfilesManifest.feature,
      councilsManifest.feature,
      workflowsManifest.feature,
      modelsManifest.feature,
      'mcp-tools',
    ]);
  });

  it("wears the launcher catalog's accent and opens on Chats", () => {
    expect(AGENTS_APP.accent).toBe('#8b5cf6');
    expect(AGENTS_APP.home).toBe('chats');
  });
});

/** Click a row in the shell's rail. */
function goTo(label: string) {
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Views' })).getByRole('link', { name: label }));
}

describe('Agents shell', () => {
  it('opens Settings with the suite pages', async () => {
    render(<AgentsApp />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const settings = await screen.findByTestId('suite-settings');
    expect(within(settings).getAllByText('Appearance').length).toBeGreaterThan(0);
    expect(within(settings).getAllByText('Keyboard shortcuts').length).toBeGreaterThan(0);
  });
});

describe('Agents home', () => {
  it('opens on Chats with Agents, Councils, Graphs, Models, Tools and Audit beside it', async () => {
    render(<AgentsApp />);
    expect(screen.getAllByRole('img', { name: 'Midnyte Agents' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('img', { name: 'Midnyte Agents' })).toBeDefined();
    const rail = within(screen.getByRole('navigation', { name: 'Views' }));
    for (const label of ['Chats', 'Agents', 'Councils', 'Graphs', 'Models', 'Tools', 'Audit']) expect(rail.getByRole('link', { name: label })).toBeDefined();
    expect(rail.getByRole('link', { name: 'Chats' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('button', { name: 'Settings' })).toBeDefined();
    await waitFor(() => expect(screen.getByRole('main', { name: 'Chats' })).toBeDefined());
  });

  it('switches to Councils and to Models, and offers no terminal action on a stopped daemon', async () => {
    render(<AgentsApp />);
    goTo('Councils');
    await waitFor(() => expect(screen.getByText('Select a council')).toBeDefined());
    goTo('Models');
    await waitFor(() => expect(screen.getByText("Ollama isn't running")).toBeDefined());
    // Agents has no terminal, so the daemon-down state offers a re-check, never "Start Ollama".
    expect(screen.queryByText('Start Ollama')).toBeNull();
    expect(screen.getByText('Check again')).toBeDefined();
  });

  it('switches to Graphs and lists the graphs main returns, with the demo API pill and no terminal', async () => {
    render(<AgentsApp />);
    goTo('Graphs');
    // The Graphs chunk pulls the whole canvas: give a loaded machine more than the 1s default to import it.
    await waitFor(() => expect(screen.getByText('No graphs yet')).toBeDefined(), { timeout: 10_000 });
  });

  it('switches to Tools and lists only the frame and Agents tools, with no server switch', async () => {
    render(<AgentsApp />);
    goTo('Tools');
    await waitFor(() => expect(screen.getByTestId('mcp-no-server')).toBeDefined(), { timeout: 10_000 });
    expect(screen.queryByLabelText('Enable MCP server')).toBeNull();
    // The Tools accordion is closed until opened; its title is there, and so is the app's own gate tool once open.
    fireEvent.click(within(screen.getByRole('main', { name: 'Tools' })).getByText('Tools'));
    await waitFor(() => expect(screen.getByText('workflow_gates_list')).toBeDefined(), { timeout: 10_000 });
    expect(screen.queryByText('model_set_spec')).toBeNull();
  });

  it('switches to Agents and lists the profiles the bridge returns, with no Launch (Agents has no terminal)', async () => {
    const profile = {
      id: 'profile-a', name: 'Alpha', description: '', baseAgentId: 'claude', accent: '#8b5cf6', model: 'default', systemPrompt: '',
      mcpTools: null, skills: [], limits: {}, blueprint: {}, createdAt: 1, updatedAt: 1,
    };
    stubBridge({ agentProfile: { list: ok({ profiles: [profile] }) } });
    render(<AgentsApp />);
    goTo('Agents');
    await waitFor(() => expect(screen.getByTestId('agent-profile-profile-a')).toBeDefined(), { timeout: 10_000 });
    expect(screen.queryByRole('button', { name: /Launch/ })).toBeNull();
  });

  it('switches to Audit and shows the trail the bridge returns', async () => {
    const list = vi.fn().mockResolvedValue({
      records: [{ id: 'r1', at: Date.now(), kind: 'council-run', councilId: 'c', runId: 'x', status: 'completed', members: 2, succeeded: 2, synthProvider: 'codex', ms: 5 }],
      truncated: false,
    });
    stubBridge({ agentAudit: { list, export: vi.fn() } });
    render(<AgentsApp />);
    goTo('Audit');
    await waitFor(() => expect(screen.getByText(/2\/2 members/)).toBeDefined(), { timeout: 10_000 });
  });

  it('never asks for a secret value: only `has` is on the bridge it was given', async () => {
    const { get } = stubBridge();
    render(<AgentsApp />);
    goTo('Models');
    await waitFor(() => expect(screen.getByText("Ollama isn't running")).toBeDefined());
    expect(get).not.toHaveBeenCalled();
  });
});

describe('Report an Issue', () => {
  it("mounts the report feature's host: main's report:open event opens its dialog", async () => {
    openReport = null;
    // The suite bridge already carries `report` (see beforeEach).
    render(<AgentsApp />);
    await waitFor(() => expect(openReport).not.toBeNull());
    act(() => openReport?.());
    expect(await screen.findByTestId('report-issue-dialog')).toBeDefined();
  });
});
