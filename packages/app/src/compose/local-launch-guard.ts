import { useCallback } from 'react';

import {
  OLLAMA_LAUNCH_CLI_LABELS,
  shortLaunchContext,
  type OllamaLaunchCli,
  type ShortLaunchContext,
} from '@midnite/studio-shared';
import type { LocalLaunchGuard } from '@midnite/studio-feature-terminal/renderer';

import type { ConfirmRequest } from '../components/confirm-dialog';
import { useOptionalDialogs } from '../components/dialog-host';
import { bridge } from '../services/bridge';
import { useUiStore } from '../store/ui-store';

/** What Ollama says about `model`'s context right now; `null` when it is enough or nothing could be read. */
async function readShortContext(model: string | null): Promise<ShortLaunchContext | null> {
  const ollama = bridge()?.ollama;
  if (!ollama) return null;
  try {
    const [settings, app, shown] = await Promise.all([
      ollama.settings.get(),
      ollama.app.get(),
      model ? ollama.show({ model }) : null,
    ]);
    return shortLaunchContext({ model, app, host: settings.host, detail: shown?.ok ? shown.value : null });
  } catch {
    // A check that fails must not stand between the user and their terminal.
    return null;
  }
}

/** The warning's words and its way to the fix. Exported for its test. */
export function shortContextRequest(
  { tokens, cause }: ShortLaunchContext,
  model: string | null,
  cli: OllamaLaunchCli,
): Omit<ConfirmRequest, 'onConfirm'> {
  const size = tokens < 1024 ? String(tokens) : `${Math.floor(tokens / 1024)}k`;
  const name = model ?? 'This model';
  const label = OLLAMA_LAUNCH_CLI_LABELS[cli];
  const why = `${label} needs 64k or more, and may stop at your first message.`;
  const openSettings = {
    secondaryLabel: 'Open Ollama settings',
    onSecondary: () => {
      const ui = useUiStore.getState();
      ui.setActiveView('settings');
      ui.setSettingsPage('ollama');
    },
  };
  const base = { title: `Not enough context for ${label}`, confirmLabel: 'Open anyway' };
  switch (cause) {
    case 'app-setting':
      return { ...base, ...openSettings, body: `Ollama is set to ${size} tokens of context. ${why} Raise Context length in Ollama settings.` };
    case 'app-auto':
      return {
        ...base,
        ...openSettings,
        body: `With Context length on automatic, Ollama uses at most ${size} tokens on this Mac. ${why} Set it to 64k in Ollama settings.`,
      };
    case 'model-setting':
      return {
        ...base,
        body: `${name} is set to ${size} tokens of context. ${why} You can make a 64k version of it in Models.`,
        secondaryLabel: 'Open Models',
        onSecondary: () => useUiStore.getState().setActiveView('models'),
      };
    case 'model-limit':
      return { ...base, body: `${name} supports at most ${size} tokens of context. ${why} Pick a model with a longer context.` };
  }
}

/** Warns before a coding CLI opens on a local model that can't hold its first prompt. Plain chat is never held up. */
export function useLocalLaunchGuard(): LocalLaunchGuard {
  const dialogs = useOptionalDialogs();
  return useCallback(
    ({ model, cli }, open) => {
      if (!cli || !dialogs || !bridge()) return open();
      void readShortContext(model).then((short) => {
        if (!short) return open();
        const { onSecondary, ...request } = shortContextRequest(short, model, cli);
        dialogs.confirm({
          ...request,
          // Nothing is lost, so there is nothing to count.
          blastRadius: null,
          onConfirm: open,
          // The host closes itself on Cancel and Confirm only.
          ...(onSecondary ? { onSecondary: () => (onSecondary(), dialogs.close()) } : {}),
        });
      });
    },
    [dialogs],
  );
}
