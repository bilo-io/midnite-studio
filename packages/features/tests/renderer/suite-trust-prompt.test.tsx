import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { testSuiteFingerprint, type TestSuite } from '@midnite/studio-shared';

import { SuiteTrustPrompt } from './suite-trust-prompt';

/** The one trust prompt (Phase 94 B): the literal command on screen, and a grant keyed on its fingerprint. */
const mutateAsync = vi.fn();
let isError = false;
vi.mock('./tests-queries', () => ({
  useTrustTestSuite: () => ({ mutateAsync, isPending: false, isError }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  isError = false;
});

const suite: TestSuite = {
  id: 'app::e2e',
  package: 'packages/app',
  packageName: '@midnite/studio-app',
  name: 'e2e',
  kind: 'e2e',
  source: 'package.json',
  sourceFile: 'packages/app/package.json',
  displayCommand: 'pnpm run e2e',
  run: { command: 'pnpm', args: ['run', 'e2e'], cwd: '/repo/packages/app' },
};

describe('SuiteTrustPrompt', () => {
  it('shows the literal command and grants on its fingerprint, then reports the grant', async () => {
    mutateAsync.mockResolvedValue({ state: 'trusted', trustedAt: 1 });
    const onTrusted = vi.fn();
    render(<SuiteTrustPrompt repoId="r1" suite={suite} onTrusted={onTrusted} />);
    expect(screen.getByText('pnpm run e2e')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Trust suite' }));
    await waitFor(() => expect(onTrusted).toHaveBeenCalledTimes(1));
    expect(mutateAsync).toHaveBeenCalledWith({ suiteId: 'app::e2e', fingerprint: testSuiteFingerprint(suite) });
  });

  it('does not report a grant that did not land', async () => {
    mutateAsync.mockResolvedValue({ state: 'untrusted', trustedAt: null });
    const onTrusted = vi.fn();
    render(<SuiteTrustPrompt repoId="r1" suite={suite} onTrusted={onTrusted} />);
    fireEvent.click(screen.getByRole('button', { name: 'Trust suite' }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    expect(onTrusted).not.toHaveBeenCalled();
  });

  it('survives a grant that rejects, reports no grant, and says so', async () => {
    mutateAsync.mockRejectedValue(new Error('ipc down'));
    isError = true;
    const onTrusted = vi.fn();
    render(<SuiteTrustPrompt repoId="r1" suite={suite} onTrusted={onTrusted} />);
    fireEvent.click(screen.getByRole('button', { name: 'Trust suite' }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    expect(onTrusted).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('Could not trust');
  });
});
