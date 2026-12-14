import { beforeEach, describe, expect, it, vi } from 'vitest';

const redeemHandoff = vi.fn();
const takeHandoffVerifier = vi.fn();

vi.mock('electron', () => ({ shell: { openExternal: vi.fn() } }));
vi.mock('../window-manager', () => ({ broadcastToAllWindows: vi.fn() }));
vi.mock('./handle', () => ({ handle: vi.fn() }));
vi.mock('@midnite/studio-runtime', () => ({ guardedFetchFor: () => vi.fn() }));
vi.mock('@midnite/studio-runtime/account/account-service', () => ({
  ACCOUNT_VAULT_KEY: 'session',
  ACCOUNT_VAULT_NAMESPACE: 'midnite-account',
  createAccountService: () => ({ redeemHandoff }),
  takeHandoffVerifier: (...args: unknown[]) => takeHandoffVerifier(...args),
}));

const vault = { get: vi.fn(), set: vi.fn(), delete: vi.fn() } as never;
const CODE = 'h'.repeat(43);

describe('launcher handoff (Phase 156 Theme D)', () => {
  beforeEach(() => {
    vi.resetModules();
    redeemHandoff.mockReset();
    takeHandoffVerifier.mockReset();
    takeHandoffVerifier.mockResolvedValue('the-verifier');
  });

  it('waits for the account service on a cold start, then redeems the code once', async () => {
    const { handleAccountHandoff, registerAccountHandlers } = await import('./account-handlers');
    redeemHandoff.mockResolvedValue({ ok: true, value: {} });
    const log = vi.fn();
    handleAccountHandoff(CODE, log);
    expect(redeemHandoff).not.toHaveBeenCalled();
    registerAccountHandlers(vault);
    await vi.waitFor(() => expect(redeemHandoff).toHaveBeenCalledExactlyOnceWith(CODE, 'the-verifier'));
  });

  it("refuses a code that arrives without the launcher's verifier file (a link alone signs nobody in)", async () => {
    const { handleAccountHandoff, registerAccountHandlers } = await import('./account-handlers');
    registerAccountHandlers(vault);
    takeHandoffVerifier.mockResolvedValue(null);
    const log = vi.fn();
    handleAccountHandoff(CODE, log);
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith('[account] launcher handoff ignored: no verifier for this code'));
    expect(redeemHandoff).not.toHaveBeenCalled();
  });

  it('ignores a malformed or refused code silently, logging only', async () => {
    const { handleAccountHandoff, registerAccountHandlers } = await import('./account-handlers');
    registerAccountHandlers(vault);
    redeemHandoff.mockResolvedValue({ ok: false, kind: 'error', message: 'Invalid or expired code' });
    const log = vi.fn();
    handleAccountHandoff(null, log);
    expect(redeemHandoff).not.toHaveBeenCalled();
    handleAccountHandoff(CODE, log);
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith('[account] launcher handoff ignored: Invalid or expired code'));
    expect(log).toHaveBeenCalledWith('[account] launcher handoff ignored: malformed code');
  });
});
