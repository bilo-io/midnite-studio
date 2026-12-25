import { describe, expect, it } from 'vitest';

import {
  LEDGER_ACTION_TOOLTIP,
  RemediationActionIdSchema,
  remediationActionTooltip,
  type RemediationAction,
  type RemediationActionId,
} from './security-findings';

const SAMPLE_ACTIONS: Record<RemediationActionId, RemediationAction> = {
  'pause-session': { id: 'pause-session', sessionId: 's-1' },
  'kill-process-group': { id: 'kill-process-group', pid: 4242 },
  'bootout-launch-item': { id: 'bootout-launch-item', domain: 'gui/501', path: '/tmp/a.plist' },
  'quarantine-file': { id: 'quarantine-file', path: '/tmp/bad.bin' },
  'restore-file': { id: 'restore-file', findingId: 'f-1', path: '/tmp/bad.bin' },
  'revoke-mcp-server': { id: 'revoke-mcp-server', serverName: 'evil-mcp' },
  'chmod-600': { id: 'chmod-600', path: '/Users/me/.env' },
  'report-issue': { id: 'report-issue', title: 'Suspicious host' },
  'open-in-agents': { id: 'open-in-agents', findingId: 'f-1' },
  mute: { id: 'mute' },
  'update-package': { id: 'update-package', name: 'lodash', from: '4.17.20', to: '4.17.21' },
  'pin-package': { id: 'pin-package', name: 'ws', from: '7.0.0', to: '8.0.0' },
  'remove-package': { id: 'remove-package', name: 'poisoned', version: '1.0.0' },
  'open-system-settings': { id: 'open-system-settings', pane: 'FileVault' },
  'copy-fix-command': { id: 'copy-fix-command', command: 'pnpm up lodash' },
  'move-to-vault': { id: 'move-to-vault', path: '/repo/.env', line: 3 },
  'redact-line': { id: 'redact-line', path: '/repo/.env', line: 3 },
  rotate: { id: 'rotate', url: 'https://github.com/settings/tokens' },
  'open-tab': { id: 'open-tab', url: 'https://example.com' },
  'close-tab': { id: 'close-tab', tabId: 'tab-7' },
  'forget-origin': { id: 'forget-origin', origin: 'https://example.com' },
};

describe('remediationActionTooltip', () => {
  it('returns a clear non-empty tooltip for every RemediationActionId', () => {
    for (const id of RemediationActionIdSchema.options) {
      const tip = remediationActionTooltip(SAMPLE_ACTIONS[id]);
      expect(tip.trim().length).toBeGreaterThan(15);
    }
    expect(remediationActionTooltip(SAMPLE_ACTIONS['update-package'])).toContain('lodash');
    expect(remediationActionTooltip(SAMPLE_ACTIONS['update-package'])).toContain('4.17.21');
    expect(remediationActionTooltip(SAMPLE_ACTIONS['copy-fix-command'])).toContain('pnpm up lodash');
  });

  it('prefers explicit action.description when provided', () => {
    expect(
      remediationActionTooltip({
        id: 'mute',
        description: 'Custom producer description for mute.',
      }),
    ).toBe('Custom producer description for mute.');
  });

  it('provides ledger tooltips for acknowledge, resolve, and reopen', () => {
    expect(LEDGER_ACTION_TOOLTIP.acknowledge.length).toBeGreaterThan(10);
    expect(LEDGER_ACTION_TOOLTIP.resolve.length).toBeGreaterThan(10);
    expect(LEDGER_ACTION_TOOLTIP.reopen.length).toBeGreaterThan(10);
  });
});
