import { describe, expect, it } from 'vitest';

import { agentPickerProviders } from './agent-model-picker';

describe('agentPickerProviders', () => {
  const agents = [{ id: 'claude', label: 'Claude' }];

  it('omits Ollama when ollama info is not provided', () => {
    const rows = agentPickerProviders(agents, 'claude');
    expect(rows.map((r) => r.id)).toEqual(['claude']);
  });

  it('adds Ollama under Local and marks it usable when reachable with installed models', () => {
    const rows = agentPickerProviders(agents, 'ollama', { reachable: true, modelCount: 2 });
    const ollama = rows.find((r) => r.id === 'ollama');
    expect(ollama).toMatchObject({
      id: 'ollama',
      label: 'Ollama',
      group: 'Local',
      recommended: true,
    });
    expect(ollama?.disabled).toBeUndefined();
  });

  it('disables Ollama under Local when unreachable or empty', () => {
    const offline = agentPickerProviders(agents, 'claude', { reachable: false, modelCount: 0 }).find(
      (r) => r.id === 'ollama',
    );
    expect(offline).toMatchObject({ group: 'Local', disabled: true, reason: 'Ollama is not running' });

    const empty = agentPickerProviders(agents, 'claude', { reachable: true, modelCount: 0 }).find(
      (r) => r.id === 'ollama',
    );
    expect(empty).toMatchObject({
      group: 'Local',
      disabled: true,
      reason: 'No Ollama models are installed — pull one on the Models page',
    });
  });
});
