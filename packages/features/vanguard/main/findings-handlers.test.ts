import { createRecordingContext, type FindingsLedger } from '@midnite/studio-runtime';
import { CHANNELS, type SecurityFinding, type SecurityFindingStatus } from '@midnite/studio-shared';
import { describe, expect, it, vi } from 'vitest';
import { registerFindingsHandlers } from './findings-handlers';
import { SILENT_LOG } from './response/run-log';

describe('findings-handlers (Phase 120 Theme A)', () => {
  it('registers securityFindingsList, setStatus, and act channels', async () => {
    const ctx = createRecordingContext();
    const mockFinding: SecurityFinding = {
      id: 'f-1',
      fingerprint: 'fp-1',
      source: 'vanguard',
      severity: 'high',
      category: 'process',
      title: 'Suspicious process',
      detail: 'Details here',
      evidence: [{ kind: 'pid', pid: 100 }],
      remediation: [{ id: 'mute' }],
      firstSeen: 1000,
      lastSeen: 1000,
      count: 1,
      status: 'open',
    };

    const mockLedger = {
      list: vi.fn(async () => [mockFinding]),
      get: vi.fn(async (id: string) => (id === 'f-1' ? mockFinding : null)),
      setStatus: vi.fn(async (id: string, status: SecurityFindingStatus) => ({
        ...mockFinding,
        id,
        status,
      })),
      record: vi.fn(),
      prune: vi.fn(),
      getSecurityDir: vi.fn(() => '/mock'),
    };

    registerFindingsHandlers(ctx, {
      ledger: () => mockLedger as unknown as FindingsLedger,
    });

    expect(ctx.channels).toEqual([
      CHANNELS.securityFindingsList,
      CHANNELS.securityFindingsSetStatus,
      CHANNELS.securityFindingsAct,
      CHANNELS.securityFindingsActPreview,
    ]);

    // Test securityFindingsList invoke
    const listRes = (await ctx.invoke(CHANNELS.securityFindingsList, {})) as {
      findings: SecurityFinding[];
    };
    expect(listRes.findings).toHaveLength(1);
    expect(listRes.findings[0]?.id).toBe('f-1');

    // Test securityFindingsSetStatus invoke
    const setStatusRes = (await ctx.invoke(CHANNELS.securityFindingsSetStatus, {
      id: 'f-1',
      status: 'acknowledged',
    })) as { ok: boolean; value: SecurityFinding };
    expect(setStatusRes.ok).toBe(true);
    expect(setStatusRes.value.status).toBe('acknowledged');

    // Test securityFindingsAct invoke for 'mute'
    const actRes = (await ctx.invoke(CHANNELS.securityFindingsAct, {
      findingId: 'f-1',
      action: { id: 'mute' },
    })) as { ok: boolean; value: { actionId: string } };
    expect(actRes.ok).toBe(true);
    expect(actRes.value.actionId).toBe('mute');
  });

  it('without response actions, act runs only mute and preview says so', async () => {
    const ctx = createRecordingContext();
    const finding = { id: 'f-1', status: 'open' } as SecurityFinding;
    registerFindingsHandlers(ctx, {
      ledger: () =>
        ({
          get: vi.fn(async () => finding),
          setStatus: vi.fn(async () => ({ ...finding, status: 'muted' })),
        }) as unknown as FindingsLedger,
    });
    expect(await ctx.invoke(CHANNELS.securityFindingsAct, { findingId: 'f-1', action: { id: 'chmod-600', path: '/x' } })).toMatchObject({
      ok: false,
      kind: 'error',
    });
    expect(await ctx.invoke(CHANNELS.securityFindingsActPreview, { findingId: 'f-1', action: { id: 'chmod-600', path: '/x' } })).toMatchObject({
      ok: false,
    });
  });

  it('routes act and preview through the response actions', async () => {
    const ctx = createRecordingContext();
    const finding = { id: 'f-1', status: 'open', remediation: [{ id: 'mute' }] } as unknown as SecurityFinding;
    const recordAction = vi.fn(async () => ({ ...finding, status: 'muted' }));
    const plan = vi.fn(async () => ({
      kind: 'ready' as const,
      radius: { actionId: 'mute' as const, confirm: false, title: 'Mute', confirmLabel: 'Mute', summary: 's', dies: [], moves: [], pauses: [], warnings: [] },
      run: async () => ({ ok: true as const, detail: 'Muted.', status: { status: 'muted' as const } }),
    }));
    registerFindingsHandlers(ctx, {
      ledger: () => ({ get: vi.fn(async () => finding), recordAction }) as unknown as FindingsLedger,
      response: () => ({ now: () => 7, unavailable: () => ({}), plan, watch: () => ({ log: SILENT_LOG, shown: true }) }),
    });
    expect(await ctx.invoke(CHANNELS.securityFindingsActPreview, { findingId: 'f-1', action: { id: 'mute' } })).toMatchObject({
      ok: true,
      value: { title: 'Mute' },
    });
    expect(await ctx.invoke(CHANNELS.securityFindingsAct, { findingId: 'f-1', action: { id: 'mute' } })).toMatchObject({
      ok: true,
      value: { actionId: 'mute', detail: 'Muted.' },
    });
    expect(recordAction).toHaveBeenCalledWith('f-1', { id: 'mute', at: 7, ok: true }, { status: 'muted' });
  });
});
