import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SETTING_SPECS, type SettingSpec } from '@midnite/studio-shared';
import type { SettingEngineChange, SettingEvaluation } from '@midnite/studio-frame';

/**
 * Phase 114 Theme E — the renderer's answer to the `settings_*` MCP tools: `settingsList` and
 * `settingApply` on `resolveUiAction`. The host's setter port is a small fake that applies the same
 * refusals as the app's `applySetting` (its own suite covers the real one); the point here is the
 * orchestration around it — registry lookup, withheld values, reveal, the confirm question, the
 * agent read-back, and the companion keys taking Phase 109's path.
 */

vi.mock('./reveal/reveal', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./reveal/reveal')>();
  return { ...actual, revealResource: vi.fn(async () => ({ ok: true as const, did: 'revealed' as const, label: 'x' })) };
});

vi.mock('./settings-announce', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./settings-announce')>();
  return { ...actual, announceRegistrySettingChange: vi.fn(async () => undefined) };
});

vi.mock('./mcp-setting-confirm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./mcp-setting-confirm')>();
  return { ...actual, askToConfirmMcpRegistrySetting: vi.fn(async () => 'approved' as const) };
});

vi.mock('@midnite/studio-frame', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@midnite/studio-frame')>()),
  hasBridge: () => false,
  bridge: () => ({ windowRole: 'main' }) as unknown,
}));

import { installCompanionHost, type CompanionSettingsHostPort } from './host';
import { createTestCompanionHost } from './testing';
import { useUiStore } from './ext';
import { askToConfirmMcpRegistrySetting } from './mcp-setting-confirm';
import { announceRegistrySettingChange } from './settings-announce';
import { resetCompanionSettingUndoForTest } from './settings-apply';
import { revealResource } from './reveal/reveal';
import { resolveUiAction } from './ui-requests';

const BY_KEY = new Map<string, SettingSpec>(SETTING_SPECS.map((spec) => [spec.key, spec]));

let values: Record<string, unknown>;
let locked: boolean;
let writes: Array<{ change: SettingEngineChange; source: string }>;

function evaluate(change: SettingEngineChange): SettingEvaluation {
  const spec = BY_KEY.get(change.key);
  if (spec === undefined) return { ok: false, key: change.key, reason: 'unknown', message: 'unknown' };
  if (locked) return { ok: false, key: spec.key, reason: 'locked', message: 'locked' };
  if (spec.tier === 'never') return { ok: false, key: spec.key, reason: 'never', message: 'never' };
  if (spec.tier === 'confirm' && change.confirmed !== true) return { ok: false, key: spec.key, reason: 'confirm', message: 'confirm' };
  if (spec.value.kind === 'number' && (typeof change.value !== 'number' || change.value > spec.value.max)) {
    return { ok: false, key: spec.key, reason: 'invalid', message: 'invalid' };
  }
  return { ok: true, key: spec.key, previous: read(spec.key), next: change.value, tier: spec.tier };
}

const read = (key: string): unknown => (key in values ? values[key] : BY_KEY.get(key)?.default);

const port: CompanionSettingsHostPort = {
  specs: () => SETTING_SPECS,
  read,
  preview: (change) => evaluate(change),
  apply: (change, source) => {
    const result = evaluate(change);
    if (result.ok) {
      values[result.key] = result.next;
      writes.push({ change, source });
    }
    return result;
  },
};

beforeEach(() => {
  values = { terminalFontSize: 13, requirePasscode: true };
  locked = false;
  writes = [];
  installCompanionHost({ ...createTestCompanionHost(), settings: port });
  useUiStore.setState({ screensaverLocked: false, companionEnabled: false, companionVolume: 0.5 } as Parameters<typeof useUiStore.setState>[0]);
  resetCompanionSettingUndoForTest();
  vi.mocked(revealResource).mockClear();
  vi.mocked(announceRegistrySettingChange).mockClear();
  vi.mocked(askToConfirmMcpRegistrySetting).mockClear();
  vi.mocked(askToConfirmMcpRegistrySetting).mockResolvedValue('approved');
});

afterEach(() => vi.useRealTimers());

const list = async (filter: { page?: 'terminal'; key?: string; companion?: boolean } = {}) => {
  const result = await resolveUiAction({ kind: 'settingsList', ...filter });
  if (!result.ok || result.value.did !== 'settingsList') throw new Error('wrong arm');
  return result.value;
};

const apply = async (key: string, value: unknown, extra: { reset?: boolean; reveal?: boolean; companion?: boolean } = {}) => {
  const result = await resolveUiAction({ kind: 'settingApply', key, value, ...extra });
  if (!result.ok || result.value.did !== 'settingApply') throw new Error('wrong arm');
  return result.value;
};

describe('settingsList', () => {
  it('lists the live registry with values, and filters by page', async () => {
    const all = await list({ companion: true });
    expect(all.settings).toHaveLength(SETTING_SPECS.length);
    // Without main's companion flag the companion's own keys are left out (Decision 6).
    const without = await list();
    expect(without.settings.some((row) => row.key.startsWith('companion') || row.key === 'voiceConversation')).toBe(false);
    expect(without.settings.length).toBeLessThan(all.settings.length);
    const terminal = await list({ page: 'terminal' });
    expect(terminal.settings.every((row) => row.page === 'terminal')).toBe(true);
    expect(terminal.settings.find((row) => row.key === 'terminalFontSize')).toMatchObject({ value: 13, settable: true });
  });

  it('gets one key with its help, and nothing for an inherited name or an unknown key', async () => {
    expect((await list({ key: 'terminalFontSize' })).settings).toEqual([
      expect.objectContaining({ key: 'terminalFontSize', help: expect.any(String) }),
    ]);
    for (const key of ['constructor', 'toString', 'hasOwnProperty', 'nope']) {
      expect((await list({ key })).settings).toEqual([]);
    }
  });

  it('withholds a never key and answers while locked', async () => {
    useUiStore.setState({ screensaverLocked: true });
    const got = await list({ key: 'requirePasscode' });
    expect(got.locked).toBe(true);
    expect(got.settings[0]).toMatchObject({ settable: false, hasValue: true });
    expect(got.settings[0]).not.toHaveProperty('value');
  });
});

describe('settingApply — direct', () => {
  it('writes through the host setter as mcp, reveals first when allowed, and announces as the agent', async () => {
    const order: string[] = [];
    vi.mocked(revealResource).mockImplementationOnce(async () => {
      order.push(`reveal:${String(values['terminalFontSize'])}`);
      return { ok: true, did: 'revealed', label: 'x' };
    });
    expect(await apply('terminalFontSize', 14, { reveal: true })).toEqual({
      did: 'settingApply',
      status: 'applied',
      key: 'terminalFontSize',
      previous: 13,
      next: 14,
    });
    expect(order).toEqual(['reveal:13']);
    expect(vi.mocked(revealResource).mock.calls[0]?.[1]).toEqual({ caller: 'mcp' });
    expect(writes).toEqual([{ change: { key: 'terminalFontSize', value: 14 }, source: 'mcp' }]);
    expect(announceRegistrySettingChange).toHaveBeenCalledWith(
      expect.objectContaining({ ok: true, key: 'terminalFontSize', next: 14 }),
      expect.objectContaining({ key: 'terminalFontSize' }),
      undefined,
      'mcp',
    );
  });

  it('does not reveal without allowUi', async () => {
    await apply('terminalFontSize', 15);
    expect(revealResource).not.toHaveBeenCalled();
    expect(values['terminalFontSize']).toBe(15);
  });

  it('resets to the spec default', async () => {
    const def = BY_KEY.get('terminalFontSize')?.default;
    values['terminalFontSize'] = 18;
    expect(await apply('terminalFontSize', undefined, { reset: true })).toMatchObject({ status: 'applied', next: def });
  });

  it('refuses unknown, inherited, never, invalid and locked — nothing written, nothing announced', async () => {
    expect(await apply('nope', 1)).toMatchObject({ status: 'refused', reason: 'unknown' });
    expect(await apply('constructor', 1)).toMatchObject({ status: 'refused', reason: 'unknown' });
    expect(await apply('requirePasscode', false)).toMatchObject({ status: 'refused', reason: 'never' });
    expect(await apply('requirePasscode', undefined, { reset: true })).toMatchObject({ status: 'refused', reason: 'never' });
    expect(await apply('terminalFontSize', 99)).toMatchObject({ status: 'refused', reason: 'invalid' });
    locked = true;
    expect(await apply('terminalFontSize', 14)).toMatchObject({ status: 'refused', reason: 'locked' });
    expect(writes).toEqual([]);
    expect(announceRegistrySettingChange).not.toHaveBeenCalled();
    expect(askToConfirmMcpRegistrySetting).not.toHaveBeenCalled();
  });
});

describe('settingApply — confirm', () => {
  it('asks in the app and applies only on a yes, confirmed', async () => {
    expect(await apply('updateChannel', 'beta')).toMatchObject({ status: 'approved', previous: 'stable', next: 'beta' });
    expect(askToConfirmMcpRegistrySetting).toHaveBeenCalledWith(
      expect.objectContaining({ previous: 'stable', next: 'beta', spec: expect.objectContaining({ key: 'updateChannel' }) }),
    );
    expect(writes).toEqual([{ change: { key: 'updateChannel', value: 'beta', confirmed: true }, source: 'mcp' }]);
  });

  it.each(['declined', 'timeout'] as const)('writes nothing when the answer is %s', async (answer) => {
    vi.mocked(askToConfirmMcpRegistrySetting).mockResolvedValueOnce(answer);
    expect(await apply('updateChannel', 'beta')).toEqual({ did: 'settingApply', status: answer, key: 'updateChannel' });
    expect(writes).toEqual([]);
  });

  it('does not ask about a change that is already in place', async () => {
    expect(await apply('updateChannel', 'stable')).toMatchObject({ status: 'applied' });
    expect(askToConfirmMcpRegistrySetting).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it('writes nothing when the screen locks while the question is open', async () => {
    vi.mocked(askToConfirmMcpRegistrySetting).mockImplementationOnce(async () => {
      locked = true;
      return 'approved';
    });
    expect(await apply('updateChannel', 'beta')).toMatchObject({ status: 'refused', reason: 'locked' });
    expect(writes).toEqual([]);
  });
});

describe('settingApply — companion keys', () => {
  it('take Phase 109’s companion path, not the registry write', async () => {
    expect(await apply('companionVolume', 0.8, { companion: true })).toMatchObject({ status: 'applied', key: 'companionVolume', previous: 0.5, next: 0.8 });
    expect(useUiStore.getState().companionVolume).toBe(0.8);
    expect(writes).toEqual([]);
  });

  it('are refused without main’s companion flag, and nothing changes', async () => {
    expect(await apply('companionVolume', 0.8)).toMatchObject({ status: 'refused', reason: 'never' });
    expect(useUiStore.getState().companionVolume).toBe(0.5);
  });

  it('never return About me, even on a refusal or an approval', async () => {
    useUiStore.setState({ screensaverLocked: true, companionAboutUser: 'likes tea' } as Parameters<typeof useUiStore.setState>[0]);
    const answer = await apply('companionAboutUser', 'likes coffee', { companion: true });
    expect(answer).toMatchObject({ status: 'refused', reason: 'locked' });
    expect(JSON.stringify(answer)).not.toContain('tea');
  });
});
