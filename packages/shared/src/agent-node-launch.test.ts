import { describe, expect, it } from 'vitest';

import { AGENT_ORCHESTRATOR_PROMPT, agentCompactLaunch, localContextProblem, withOrchestratorPrompt } from './agent-node-launch';
import { launchContextTokens } from './ollama-launch-context';

const ON = ['--settings', '{"autoCompactEnabled":true}'];

describe('agentCompactLaunch', () => {
  it('turns Claude compaction on, and leaves the point to it when no limit is set', () => {
    expect(agentCompactLaunch('claude', {})).toEqual({ args: ON, env: {} });
  });

  it("sets Claude's window, never below the minimum it accepts", () => {
    expect(agentCompactLaunch('claude', { tokens: 150_000 }).env).toEqual({ CLAUDE_CODE_AUTO_COMPACT_WINDOW: '150000' });
    expect(agentCompactLaunch('claude', { tokens: 32_000 }).env).toEqual({ CLAUDE_CODE_AUTO_COMPACT_WINDOW: '100000' });
  });

  it("tells Claude a local model's real context, and never more than it", () => {
    const local = { contextTokens: 262_144 };
    expect(agentCompactLaunch('claude', { local }).env).toEqual({ CLAUDE_CODE_MAX_CONTEXT_TOKENS: '262144' });
    expect(agentCompactLaunch('claude', { local, tokens: 400_000 }).env).toEqual({ CLAUDE_CODE_MAX_CONTEXT_TOKENS: '262144' });
    expect(agentCompactLaunch('claude', { local: { contextTokens: null } }).env).toEqual({});
  });

  it('shortens replies in a small window, so the reserve for them does not fill it', () => {
    const env = (tokens?: number) => agentCompactLaunch('claude', { local: { contextTokens: 65_536 }, tokens }).env;
    expect(env()).toEqual({ CLAUDE_CODE_MAX_CONTEXT_TOKENS: '65536', CLAUDE_CODE_MAX_OUTPUT_TOKENS: '8192' });
    expect(env(20_000).CLAUDE_CODE_MAX_CONTEXT_TOKENS).toBe('48000');
  });

  it('names a local context Claude cannot work in', () => {
    expect(localContextProblem('claude', 'gemma4', 32_768)).toMatch(/^gemma4 runs with a 33k context, and Claude needs at least 48k\./);
    expect(localContextProblem('claude', 'gemma4', 65_536)).toBeNull();
    expect(localContextProblem('claude', 'gemma4', null)).toBeNull();
    expect(localContextProblem('codex', 'gemma4', 32_768)).toBeNull();
  });

  it('gives Codex its limit, and on a local model the window it sits in', () => {
    expect(agentCompactLaunch('codex', {}).args).toEqual([]);
    expect(agentCompactLaunch('codex', { tokens: 64_000 }).args).toEqual(['-c', 'model_auto_compact_token_limit=64000']);
    expect(agentCompactLaunch('codex', { local: { contextTokens: 40_000 } }).args).toEqual([
      '-c',
      'model_context_window=40000',
      '-c',
      'model_auto_compact_token_limit=36000',
    ]);
  });

  it('adds nothing for an agent that compacts on its own terms', () => {
    expect(agentCompactLaunch('opencode', { tokens: 64_000 })).toEqual({ args: [], env: {} });
  });
});

describe('withOrchestratorPrompt', () => {
  it('makes a capable agent the orchestrator unless the step opts out', () => {
    expect(withOrchestratorPrompt('Do it', 'claude', undefined)).toBe(`Do it\n\n${AGENT_ORCHESTRATOR_PROMPT}`);
    expect(withOrchestratorPrompt('Do it', 'claude', false)).toBe('Do it');
    expect(withOrchestratorPrompt('Do it', 'aider', undefined)).toBe('Do it');
  });
});

describe('launchContextTokens', () => {
  const base = { model: 'gemma4', detail: null, app: null, host: null, running: [] };
  const app = { installed: true, running: true, reason: null, autoContextCeiling: 32_768 } as never;

  it('believes a loaded model first, with or without its tag', () => {
    expect(launchContextTokens({ ...base, app, running: [{ name: 'gemma4:latest', contextLength: 262_144 }] })).toBe(262_144);
  });

  it("uses the model's own num_ctx, capped at what it supports", () => {
    expect(launchContextTokens({ ...base, detail: { parameters: 'num_ctx 65536', contextLength: 8192 } })).toBe(8192);
  });

  it("falls back to the app's setting, then its automatic size, and only for the app's own server", () => {
    const withConfig = (contextLength: number | null) =>
      ({ installed: true, running: true, reason: null, autoContextCeiling: 32_768, config: { contextLength } }) as never;
    expect(launchContextTokens({ ...base, app: withConfig(65_536) })).toBe(65_536);
    expect(launchContextTokens({ ...base, app: withConfig(null) })).toBe(32_768);
    expect(launchContextTokens({ ...base, app: withConfig(null), host: 'http://10.0.0.2:11434' })).toBeNull();
  });

  it("reads a cloud model's own limit", () => {
    expect(launchContextTokens({ ...base, model: 'qwen3.5:cloud', detail: { parameters: null, contextLength: 256_000 } as never })).toBe(256_000);
  });
});
