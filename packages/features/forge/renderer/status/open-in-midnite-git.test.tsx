// vitest/jsdom: whether the action shows, and what it calls — no browser capability needed.
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderWithForgeHost } from '../test-host';
import { OpenInMidniteGitButton } from './open-in-midnite-git';

afterEach(cleanup);

const LOCAL = { kind: 'forgejo' as const, host: '127.0.0.1:3000' };
const GITHUB = { kind: 'github' as const, host: 'github.com' };

describe('OpenInMidniteGitButton', () => {
  it('shows for an item on the local forge and calls the host', () => {
    const openInMidniteGit = vi.fn();
    renderWithForgeHost(<OpenInMidniteGitButton repoId="repo-1" origin={LOCAL} />, { openInMidniteGit });
    fireEvent.click(screen.getByRole('button', { name: 'Open in Midnite Git' }));
    expect(openInMidniteGit).toHaveBeenCalledTimes(1);
  });

  it("falls back to the repository's forge kind when the item carries no forge tag", () => {
    renderWithForgeHost(<OpenInMidniteGitButton repoId="repo-1" />, { openInMidniteGit: vi.fn(), useForgeKind: () => 'forgejo' });
    expect(screen.getByRole('button', { name: 'Open in Midnite Git' })).toBeTruthy();
  });

  it('is absent for a GitHub item, and in a host without Midnite Git', () => {
    renderWithForgeHost(<OpenInMidniteGitButton repoId="repo-1" origin={GITHUB} />, { openInMidniteGit: vi.fn(), useForgeKind: () => 'forgejo' });
    expect(screen.queryByRole('button', { name: 'Open in Midnite Git' })).toBeNull();
    cleanup();
    renderWithForgeHost(<OpenInMidniteGitButton repoId="repo-1" origin={LOCAL} />);
    expect(screen.queryByRole('button', { name: 'Open in Midnite Git' })).toBeNull();
  });
});
