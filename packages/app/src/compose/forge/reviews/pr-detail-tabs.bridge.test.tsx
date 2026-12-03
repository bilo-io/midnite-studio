import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { fixtures } from '../../../../test-support/fixtures';
import type { MockFixtures } from '../../../../test-support/mock-bridge';
import { renderView } from '../../../../test-support/render';
import { PrDetail } from '@midnite/studio-feature-forge/renderer/testing';

/**
 * Migrated from `e2e/reviews.spec.ts` (Phase 116 Theme C, wave 2): the pull
 * request detail's Overview, header, Files, Conversation and Checks tabs, and
 * the signed-out `gh` hint. Driven through `PrDetail` over the same
 * `buildMockBridge` the Playwright spec serialised, so each fixture is the one
 * the e2e test used. The terminal-header hit-test and the in-app browser tab
 * the "open the whole diff" button creates stay in Playwright (real layout and
 * the browser pane).
 */

const MAIN = '/tmp/midnite-studio';

const REMOTES = [
  {
    name: 'origin',
    fetchUrl: 'git@github.com:bilo-io/midnite-studio.git',
    pushUrl: 'git@github.com:bilo-io/midnite-studio.git',
    forge: { host: 'github.com', owner: 'bilo-io', repo: 'midnite-studio', kind: 'github' },
  },
];

const HEAD_SHA = 'a'.repeat(40);

const pull = {
  number: 42,
  title: 'Reviews page',
  state: 'open',
  isDraft: false,
  reviewDecision: 'APPROVED',
  checks: 'passing',
  headBranch: 'feature/reviews',
  author: 'bilo',
  url: 'https://github.com/bilo-io/midnite-studio/pull/42',
};

const pullDetail = {
  body: 'Why this exists: reading a PR should not need a browser.',
  headSha: HEAD_SHA,
  baseBranch: 'main',
  additions: 120,
  deletions: 8,
  changedFiles: 2,
  mergeable: 'MERGEABLE',
};

/** A `FileDiff` as main would have parsed it — the shape the renderer receives. */
const fileDiff = (
  path: string,
  lines: { kind: 'add' | 'del' | 'ctx'; text: string }[],
): Record<string, unknown> => ({
  path,
  oldPath: null,
  change: 'modified',
  binary: false,
  oldMode: null,
  newMode: null,
  hunks: [
    {
      oldStart: 1,
      oldLines: lines.length,
      newStart: 1,
      newLines: lines.length,
      heading: '',
      lines: lines.map((line, index) => ({
        kind: line.kind,
        oldNo: line.kind === 'add' ? null : index + 1,
        newNo: line.kind === 'del' ? null : index + 1,
        text: line.text,
        ranges: [],
        noNewline: false,
      })),
    },
  ],
  insertions: lines.filter((line) => line.kind === 'add').length,
  deletions: lines.filter((line) => line.kind === 'del').length,
  contextLines: 3,
  combined: false,
  truncated: false,
  droppedLines: 0,
});

const run = {
  id: '1',
  name: 'CI',
  status: 'completed',
  conclusion: 'failure',
  headBranch: 'feature/reviews',
  headSha: HEAD_SHA,
  createdAt: '2026-08-26T10:00:00Z',
  url: 'https://github.com/bilo-io/midnite-studio/actions/runs/1',
  event: 'pull_request',
  workflowId: '900',
  workflowName: 'CI',
  number: 128,
};

const base: MockFixtures = {
  ...fixtures,
  remotes: REMOTES,
  statusEntries: [],
  statusByWorktree: { [MAIN]: [] },
};

const withPull = (over: Partial<NonNullable<MockFixtures['forge']>> = {}): MockFixtures => ({
  ...base,
  forge: {
    cli: { reason: 'ready' },
    pulls: [pull],
    pullDetail: { '42': pullDetail },
    ...over,
  },
});

async function openPull(data: MockFixtures): Promise<HTMLElement> {
  renderView(<PrDetail repoId="repo-1" number={42} />, { fixtures: data });
  return screen.findByRole('region', { name: /^Pull request #42/ });
}

const tab = (name: string | RegExp) => screen.getByRole('tab', { name });

afterEach(cleanup);

describe('PrDetail tabs through the real bridge', () => {
  it('opens on Overview, showing what it is before what changed', async () => {
    await openPull(withPull());
    expect(tab('Overview').getAttribute('aria-selected')).toBe('true');
    expect(await within(screen.getByRole('tabpanel', { name: 'Overview' })).findByText(/reading a PR should not need a browser/)).toBeTruthy();
  });

  it('the PR header reads from the listing, then fills in from the detail fetch', async () => {
    const header = await openPull(withPull());
    expect(within(header).getByRole('heading', { name: /#42 Reviews page/ })).toBeTruthy();
    expect(within(header).getByLabelText('Open. This pull request is open and approved.').textContent).toBe('Open');
    await waitFor(() => expect(header.textContent).toContain('bilo wants to merge feature/reviews into main'));
    expect(header.textContent).toContain('2 files +120 \u22128');
  });

  it('the Files tab renders each changed file through the shared DiffView, collapsing unmounts it', async () => {
    await openPull(
      withPull({
        pullFiles: {
          '42': {
            files: [
              fileDiff('src/app.tsx', [
                { kind: 'ctx', text: 'const a = 1;' },
                { kind: 'add', text: 'const b = 2;' },
              ]),
              fileDiff('docs/readme.md', [{ kind: 'del', text: 'stale line' }]),
            ],
          },
        },
      }),
    );
    fireEvent.click(tab('Files'));
    await waitFor(() => expect(document.body.textContent).toContain('src/app.tsx'));
    expect(document.body.textContent).toContain('docs/readme.md');
    expect(screen.getByText('const b = 2;')).toBeTruthy();
    expect(screen.getByText('stale line')).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button').find((b) => b.textContent?.includes('docs/readme.md'))!);
    expect(screen.queryByText('stale line')).toBeNull();
  });

  it('a capped diff says how much it dropped and offers the forge', async () => {
    await openPull(
      withPull({
        pullFiles: {
          '42': {
            files: [fileDiff('src/app.tsx', [{ kind: 'add', text: 'one' }])],
            truncated: true,
            omittedFiles: 37,
            totalBytes: 4 * 1024 * 1024,
          },
        },
      }),
    );
    fireEvent.click(tab('Files'));
    expect(await screen.findByText(/37 more files are not shown/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open the whole diff on GitHub' })).toBeTruthy();
  });

  it('Conversation interleaves discussion and review verdicts', async () => {
    await openPull(
      withPull({
        pullComments: {
          '42': [
            { id: '1', kind: 'comment', author: 'reviewer', body: 'Should this cache?', createdAt: '2026-08-20T10:00:00Z', url: '', reviewState: null },
            { id: '2', kind: 'review', author: 'maintainer', body: 'Reads well now.', createdAt: '2026-08-21T10:00:00Z', url: '', reviewState: 'APPROVED' },
          ],
        },
      }),
    );
    fireEvent.click(tab('Conversation'));
    const thread = await screen.findByRole('list', { name: 'Conversation' });
    expect(within(thread).getByText('Should this cache?')).toBeTruthy();
    expect(within(thread).getByText('Reads well now.')).toBeTruthy();
    expect(within(thread).getByRole('img', { name: 'Approved' })).toBeTruthy();
  });

  it('an empty conversation is a sentence, not a blank pane', async () => {
    await openPull(withPull());
    fireEvent.click(tab('Conversation'));
    expect(await screen.findByText('Nobody has commented on this pull request.')).toBeTruthy();
  });

  it('Checks resolves the head sha to a run and shows its job tree', async () => {
    await openPull(
      withPull({
        runs: [run],
        runDetail: {
          '1': {
            jobs: [
              {
                id: '10',
                name: 'typecheck',
                status: 'completed',
                conclusion: 'failure',
                startedAt: '2026-08-26T10:00:10Z',
                completedAt: '2026-08-26T10:01:00Z',
                url: 'https://github.com/bilo-io/midnite-studio/actions/runs/1/job/10',
                steps: [],
              },
            ],
          },
        },
        runLogs: { '1': { lines: ['typecheck\tRun tsc\t2026-08-26T10:00:11Z error TS2304'] } },
      }),
    );
    fireEvent.click(tab(/Checks/));
    const jobs = await screen.findByRole('list', { name: 'Jobs' });
    expect(within(jobs).getByText('typecheck')).toBeTruthy();
  });

  it('Checks says so when no cached run matches the head commit', async () => {
    // A run on a DIFFERENT sha must not be claimed as this PR's.
    await openPull(withPull({ runs: [{ ...run, headSha: 'b'.repeat(40) }] }));
    fireEvent.click(tab(/Checks/));
    expect(await screen.findByText(/No workflow run on feature\/reviews was triggered on aaaaaaa/)).toBeTruthy();
  });

  it('a signed-out gh gets the fix-it hint, not a claim about the pull request', async () => {
    const detail = await openPull({
      ...base,
      forge: {
        cli: { reason: 'not-authenticated', hint: 'Run `gh auth login` in a terminal.' },
        pulls: [pull],
        pullDetail: { '42': pullDetail },
      },
    });
    fireEvent.click(tab('Files'));
    await waitFor(() => expect(within(detail).getAllByText('Run `gh auth login` in a terminal.').length).toBeGreaterThan(0));
    expect(within(detail).queryByText('This pull request changes no files.')).toBeNull();

    fireEvent.click(tab('Conversation'));
    await waitFor(() => expect(within(detail).getAllByText('Run `gh auth login` in a terminal.').length).toBeGreaterThan(0));
    expect(within(detail).queryByText('Nobody has commented on this pull request.')).toBeNull();
  });
});
