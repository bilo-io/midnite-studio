import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSlidesStore } from '@midnite/studio-feature-slides/renderer';
import { SlidesModal } from '@midnite/studio-feature-slides/renderer/modal';
import { PrDetail } from '@midnite/studio-feature-forge/renderer/testing';
import { IssueDetail } from '@midnite/studio-feature-tasks/renderer/testing';

import { fixtures } from '../../../test-support/fixtures';
import type { MockFixtures } from '../../../test-support/mock-bridge';
import { renderView } from '../../../test-support/render';

/**
 * Migrated from `e2e/slides.spec.ts` (Phase 82 Theme C, wave 8) — the three
 * surface-specific tests wave 5 left in Playwright: a PR description, an Issue
 * detail body and a conversation comment each derive their own
 * `MarkdownSource` and open the same deck. Mounted directly with `SlidesModal`
 * beside them (the deck overlays, exactly as in the app); no rail/routing
 * shell is needed to prove the wiring. The e2e spec is deleted.
 */

beforeEach(() => {
  // Titles render whole on first paint (see slides-modal.bridge.test.tsx).
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));
  useSlidesStore.setState({ deck: null, activeMarkdown: null });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const REMOTES = [
  {
    name: 'origin',
    fetchUrl: 'git@github.com:bilo-io/midnite-studio.git',
    pushUrl: 'git@github.com:bilo-io/midnite-studio.git',
    forge: { host: 'github.com', owner: 'bilo-io', repo: 'midnite-studio', kind: 'github' },
  },
];

const PR_BODY = ['# Reviews page', '', '## Why', '', 'Reading a PR should not need a browser.'].join(
  '\n',
);

const prFixtures: MockFixtures = {
  ...fixtures,
  remotes: REMOTES,
  statusEntries: [],
  forge: {
    cli: { reason: 'ready' },
    pulls: [
      {
        number: 42,
        title: 'Reviews page',
        state: 'open',
        isDraft: false,
        reviewDecision: 'APPROVED',
        checks: 'passing',
        headBranch: 'feature/reviews',
        author: 'bilo',
        url: 'https://github.com/bilo-io/midnite-studio/pull/42',
      },
    ],
    pullDetail: {
      '42': {
        body: PR_BODY,
        headSha: 'a'.repeat(40),
        baseBranch: 'main',
        additions: 1,
        deletions: 1,
        changedFiles: 1,
        mergeable: 'MERGEABLE',
      },
    },
  },
};

const ISSUE = {
  id: '',
  number: 9,
  title: 'Bug report',
  state: 'open' as const,
  author: 'bilo',
  labels: [],
  assignees: [],
  createdAt: '2026-08-01T09:00:00Z',
  updatedAt: '2026-08-01T09:00:00Z',
  url: 'https://github.com/bilo-io/midnite-studio/issues/9',
  milestone: null,
};

const issueFixtures: MockFixtures = {
  ...fixtures,
  remotes: REMOTES,
  statusEntries: [],
  forge: {
    cli: { reason: 'ready' },
    issues: [ISSUE],
    issueDetail: { '9': { body: ['# Bug report', '', 'Details of the **bug**.'].join('\n') } },
    issueComments: {
      '9': [
        {
          id: 'c1',
          kind: 'comment',
          author: 'someone',
          body: 'Reproduces here too, no heading in this one.',
          createdAt: '2026-08-02T09:00:00Z',
          url: '',
          reviewState: null,
        },
      ],
    },
  },
};

const key = (k: string) => fireEvent.keyDown(window, { key: k });

describe('presenting from a forge surface', () => {
  it('a PR description opens the same deck', async () => {
    renderView(
      <>
        <PrDetail repoId="repo-1" number={42} />
        <SlidesModal />
      </>,
      { fixtures: prFixtures },
    );
    await screen.findByRole('region', { name: 'Pull request #42' });
    await screen.findByText(/Reading a PR should not need/);

    fireEvent.click(screen.getByRole('button', { name: 'Present as slides' }));
    const deck = within(screen.getByTestId('slides-deck'));
    expect(deck.getByRole('heading', { name: 'Reviews page' })).toBeTruthy();
    key('End');
    expect(deck.getByRole('heading', { name: 'Why' })).toBeTruthy();
    expect(deck.getByText('Reading a PR should not need a browser.')).toBeTruthy();
  });

  it('an Issue detail opens a deck whose cover title is the body’s h1', async () => {
    renderView(
      <>
        <IssueDetail repoId="repo-1" issue={ISSUE} />
        <SlidesModal />
      </>,
      { fixtures: issueFixtures },
    );
    const detail = within(await screen.findByRole('region', { name: 'Issue detail' }));
    await screen.findByText('Reproduces here too, no heading in this one.');

    // The body's own button comes first in DOM order, ahead of the comments'.
    fireEvent.click(detail.getAllByRole('button', { name: 'Present as slides' })[0]!);
    const deck = within(screen.getByTestId('slides-deck'));
    expect(deck.getByRole('heading', { name: 'Bug report' })).toBeTruthy();
    key('Escape');
    expect(screen.queryByTestId('slides-deck')).toBeNull();
  });

  it('a conversation comment’s Present button targets the comment, and never steals the body’s slot', async () => {
    renderView(
      <>
        <IssueDetail repoId="repo-1" issue={ISSUE} />
        <SlidesModal />
      </>,
      { fixtures: issueFixtures },
    );
    const detail = within(await screen.findByRole('region', { name: 'Issue detail' }));
    await screen.findByText('Reproduces here too, no heading in this one.');

    const buttons = detail.getAllByRole('button', { name: 'Present as slides' });
    expect(buttons.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(buttons[buttons.length - 1]!);
    const deck = within(screen.getByTestId('slides-deck'));
    // A fresh deck has no step revealed yet.
    key('ArrowRight');
    expect(deck.getByText('Reproduces here too, no heading in this one.')).toBeTruthy();
    // No heading in the comment: a single "Untitled" slide, never the issue's cover.
    expect(deck.queryByRole('heading', { name: 'Bug report' })).toBeNull();
    key('Escape');
    expect(screen.queryByTestId('slides-deck')).toBeNull();

    // The body's own button still targets the issue body.
    fireEvent.click(detail.getAllByRole('button', { name: 'Present as slides' })[0]!);
    expect(
      within(screen.getByTestId('slides-deck')).getByRole('heading', { name: 'Bug report' }),
    ).toBeTruthy();
  });
});
