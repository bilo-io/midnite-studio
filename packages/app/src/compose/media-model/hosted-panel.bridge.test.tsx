import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useModelPrefs } from '@midnite/studio-feature-media-model/events';

import { fixtures } from '../../../test-support/fixtures';
import { renderView } from '../../../test-support/render';
import { useUiStore } from '../../store/ui-store';
import { MediaView } from '../../features/media/media-view';
import { ModelSettingsSection } from '../media-model-settings';

/**
 * Media ▸ Models ▸ Hosted through the mock bridge (Phase 103 Theme K): off by default the tier is not offered at all;
 * switched on, nothing is sent until the user has a key and has ticked the off-device notice; the request then
 * carries the acknowledgement. Switching the tier off withdraws every acknowledgement.
 */
const SLOW = { timeout: 8000 };

const open = () => renderView(<MediaView />, { fixtures: { ...fixtures, media: { files: { 'model:props': {} } } }, uiState: { selectedRepoId: 'repo-1' } });

type Bridge = {
  secrets: { has: (req: { key: string }) => Promise<{ hasKey: boolean }> };
  media: { model: { generate: (req: unknown) => Promise<unknown> } };
};
const bridge = () => (window as unknown as { midniteStudio: Bridge }).midniteStudio;

const PREFS = { tier: 'procedural' as const, engineId: 'ollama', ollamaModel: 'qwen2.5-coder:7b', agentModel: 'default' as const, visionModel: '', maxIterations: 5 };

beforeEach(() => {
  useUiStore.setState({ mediaTab: 'model', mediaPaneCollapsed: {}, collapsedAccordionSections: [], activeView: 'media' });
  useModelPrefs.setState({ ...PREFS, hostedEnabled: false, hostedProvider: 'meshy', hostedAcknowledged: [] });
});
afterEach(cleanup);

describe('Hosted tier', () => {
  it('is off by default: the tier switch offers exactly Procedural and SF3D', async () => {
    expect(useModelPrefs.getInitialState().hostedEnabled).toBe(false);
    open();
    await screen.findByTestId('model-tier-sf3d', {}, SLOW);
    expect(within(screen.getByTestId('model-tier')).getAllByRole('radio')).toHaveLength(2);
    expect(screen.queryByTestId('model-tier-hosted')).toBeNull();
  });

  it('a remembered hosted tier falls back to Procedural while the switch is off', async () => {
    useModelPrefs.setState({ tier: 'hosted' });
    open();
    await screen.findByTestId('model-tier-sf3d', {}, SLOW);
    expect(screen.getByTestId('model-tier-procedural').getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByTestId('model-hosted')).toBeNull();
  });

  it('sends nothing until a key is set and the off-device notice is ticked, then sends the acknowledgement', async () => {
    useModelPrefs.setState({ hostedEnabled: true, tier: 'hosted' });
    open();
    // The query has run once on mount; a fresh spy answers the next ones, and the provider switch below refetches.
    const has = vi.spyOn(bridge().secrets, 'has').mockImplementation(async ({ key }) => ({ hasKey: key === 'media.meshyApiKey' }));
    const generate = vi.spyOn(bridge().media.model, 'generate');
    fireEvent.click(await screen.findByTestId('model-hosted-tripo', {}, SLOW));
    fireEvent.click(screen.getByTestId('model-hosted-meshy'));
    const panel = await screen.findByTestId('model-hosted', {}, SLOW);
    expect(within(panel).getByTestId('model-hosted-notice').textContent).toContain('off this Mac');

    fireEvent.change(within(panel).getByTestId('model-hosted-prompt'), { target: { value: 'a wooden chest' } });
    const button = within(panel).getByTestId('model-hosted-generate') as HTMLButtonElement;
    await waitFor(() => expect(within(panel).getByTestId('model-hosted-blocked').textContent).toContain('off-device notice'));
    expect(button.disabled).toBe(true);
    expect(has).toHaveBeenCalledWith({ key: 'media.meshyApiKey' });

    fireEvent.click(within(panel).getByTestId('model-hosted-ack'));
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(generate).toHaveBeenCalledOnce());
    expect(generate.mock.calls[0]![0]).toMatchObject({ prompt: 'a wooden chest', engine: { kind: 'hosted', provider: 'meshy', acknowledgedOffDevice: true } });

    // Like SF3D, a finished run hands over to the prompt box, where the next step is refining it with an agent.
    await waitFor(() => expect(useModelPrefs.getState().tier).toBe('procedural'));
  });

  it('a provider without a key says so, and each provider is acknowledged on its own', async () => {
    useModelPrefs.setState({ hostedEnabled: true, tier: 'hosted', hostedProvider: 'tripo', hostedAcknowledged: ['meshy'] });
    open();
    const panel = await screen.findByTestId('model-hosted', {}, SLOW);
    await waitFor(() => expect(within(panel).getByTestId('model-hosted-no-key').textContent).toContain('Tripo'));
    expect((within(panel).getByTestId('model-hosted-ack') as HTMLInputElement).checked).toBe(false);
    expect((within(panel).getByTestId('model-hosted-generate') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Settings ▸ Media ▸ Models', () => {
  it('switches the tier on, shows both key rows, and switching off withdraws the acknowledgements', async () => {
    renderView(<ModelSettingsSection />);
    expect(screen.queryByText('Meshy API key')).toBeNull();
    fireEvent.click(screen.getByRole('switch'));
    expect(useModelPrefs.getState().hostedEnabled).toBe(true);
    expect(await screen.findByText('Meshy API key')).toBeTruthy();
    expect(screen.getByText('Tripo API key')).toBeTruthy();

    useModelPrefs.setState({ hostedAcknowledged: ['meshy', 'tripo'] });
    fireEvent.click(screen.getByRole('switch'));
    expect(useModelPrefs.getState()).toMatchObject({ hostedEnabled: false, hostedAcknowledged: [] });
  });
});
