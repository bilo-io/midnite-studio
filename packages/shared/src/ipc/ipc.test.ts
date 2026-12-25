import { describe, expect, it } from 'vitest';

import { DiagnosticsTrustStateSchema, commandFingerprint } from '../domain/diagnostics';
import { ForgeRunSchema } from '../domain/forge';
import {
  CalendarDaySchema,
  ContributorStatSchema,
  STATS_WINDOW_DAYS,
} from '../domain/stats';
import {
  METRICS_ACTIVE_INTERVAL_MS,
  METRICS_IDLE_INTERVAL_MS,
  metricsPresent,
} from '../domain/metrics';
import {
  COMMAND_IDS,
  DEFAULT_KEYMAP,
  GLOBAL_CHORDS,
  TERMINAL_YIELD_COMMANDS,
  YIELD_ROOTS,
  isCommandId,
} from '../keybindings';
import { ClosedSessionSchema, closedFromSession } from '../domain/session-history';
import { CHANNELS, EVENT_CHANNELS } from './channels';
import * as schemas from './schemas';

describe('channels', () => {
  it('has no duplicate channel names', () => {
    // A duplicate is a silent cross-wiring: two handlers registered on one name
    // and whichever registered last wins.
    const all = [...Object.values(CHANNELS), ...Object.values(EVENT_CHANNELS)];
    expect(new Set(all).size).toBe(all.length);
  });

  it('namespaces every channel under mstudio:', () => {
    for (const name of [...Object.values(CHANNELS), ...Object.values(EVENT_CHANNELS)]) {
      expect(name.startsWith('mstudio:')).toBe(true);
    }
  });
});

describe('diagnostics contract', () => {
  const command = {
    command: '/repo/node_modules/.bin/eslint',
    args: ['.', '--format', 'json'],
    parser: 'eslint' as const,
    ecosystem: 'javascript' as const,
  };

  it('takes a repoId and nothing else on every verb but trust', () => {
    // Main resolves the checkout and reads the command from its own store. A
    // path or a command on these calls would make the renderer the thing that
    // decides what gets executed — see diag-handlers.ts.
    for (const schema of [
      schemas.DiagTrustStatusRequest,
      schemas.DiagUntrustRequest,
      schemas.DiagDetectRequest,
      schemas.DiagRunRequest,
    ]) {
      expect(Object.keys(schema.shape)).toEqual(['repoId']);
    }
  });

  it('carries the command only on trust, where it is what is being approved', () => {
    expect(Object.keys(schemas.DiagTrustRequest.shape).sort()).toEqual(['command', 'repoId']);
  });

  it('rejects a command with no executable', () => {
    expect(() =>
      schemas.DiagTrustRequest.parse({ repoId: 'r', command: { ...command, command: '' } }),
    ).toThrow();
  });

  it('rejects a parser this build cannot read', () => {
    // The gate that stops a proposal whose output would always be parse-failed.
    expect(() =>
      schemas.DiagTrustRequest.parse({ repoId: 'r', command: { ...command, parser: 'golangci' } }),
    ).toThrow();
  });

  it('fingerprints a command by its whole argument vector', () => {
    expect(commandFingerprint(command)).toBe(commandFingerprint({ ...command }));
    expect(commandFingerprint(command)).not.toBe(
      commandFingerprint({ ...command, args: [...command.args, '--fix'] }),
    );
  });

  it('cannot be fooled by re-splitting an argument', () => {
    // NUL-joined for the same reason the git parsers are: any printable
    // separator makes ['a b'] and ['a', 'b'] fingerprint alike, and this value
    // decides whether something executes.
    expect(commandFingerprint({ ...command, args: ['a b'] })).not.toBe(
      commandFingerprint({ ...command, args: ['a', 'b'] }),
    );
  });

  it('distinguishes a changed command from one never approved', () => {
    expect(DiagnosticsTrustStateSchema.options).toContain('command-changed');
    expect(DiagnosticsTrustStateSchema.options).toContain('untrusted');
  });

  it('makes every failure a reason code rather than a throw', () => {
    const parsed = schemas.DiagRunResponse.parse({
      ok: false,
      reason: 'untrusted',
      hint: 'not enabled',
    });
    expect(parsed.ok).toBe(false);
  });

  it('keeps counts and rows separable so a cap cannot understate the total', () => {
    const parsed = schemas.DiagRunResponse.parse({
      ok: true,
      errorCount: 900,
      warningCount: 100,
      rows: [],
      withheld: 1000,
      ranAt: 1,
      durationMs: 2,
    });
    expect(parsed.ok && parsed.errorCount).toBe(900);
  });
});

describe('tests contract', () => {
  it('takes a repoId and nothing else on discover', () => {
    expect(Object.keys(schemas.TestsDiscoverRequest.shape)).toEqual(['repoId']);
  });

  it('takes a repoId and a suiteId — never a command — on trustStatus, untrust, run and cancel', () => {
    for (const schema of [
      schemas.TestsTrustStatusRequest,
      schemas.TestsUntrustRequest,
      schemas.TestsRunRequest,
    ]) {
      expect(Object.keys(schema.shape).sort()).toEqual(['repoId', 'suiteId']);
    }
    expect(Object.keys(schemas.TestsCancelRequest.shape)).toEqual(['runId']);
  });

  it('carries a fingerprint on trust, never the run command itself', () => {
    // What crosses on `trust` is a confirmation of the suite the prompt
    // showed — main re-derives the actual argument vector from its own
    // discovery pass, exactly as `diag-handlers.ts` does for a proposed
    // linter. See tests-handlers.ts.
    expect(Object.keys(schemas.TestsTrustRequest.shape).sort()).toEqual([
      'fingerprint',
      'repoId',
      'suiteId',
    ]);
  });

  it('run resolves with a run id immediately, not a finished result', () => {
    const parsed = schemas.TestsRunResponse.parse({ ok: true, runId: 'r1' });
    expect(parsed).toEqual({ ok: true, runId: 'r1' });
  });
});

describe('request schemas', () => {
  it('applies the log stream defaults', () => {
    const parsed = schemas.LogStartRequest.parse({ repoId: 'r', requestId: 'q1' });
    expect(parsed.limit).toBe(50_000);
  });

  it('rejects an empty repoId', () => {
    expect(() => schemas.StatusGetRequest.parse({ repoId: '' })).toThrow();
  });

  it('requires at least one path to stage', () => {
    expect(() => schemas.StageRequest.parse({ repoId: 'r', paths: [] })).toThrow();
  });

  it('requires at least one sha to cherry-pick', () => {
    expect(() => schemas.CherryPickRequest.parse({ repoId: 'r', shas: [] })).toThrow();
  });

  it('constrains reset to the three real modes', () => {
    expect(schemas.ResetRequest.parse({ repoId: 'r', target: 'HEAD~1', mode: 'hard' }).mode).toBe(
      'hard',
    );
    expect(() =>
      schemas.ResetRequest.parse({ repoId: 'r', target: 'HEAD~1', mode: 'keep' }),
    ).toThrow();
  });

  it('has no force flag on push', () => {
    // No force-push exists anywhere in the MVP (INITIAL_PLAN → Risks). If this
    // ever fails, someone added one without the --force-with-lease gating.
    const parsed = schemas.PushRequest.parse({ repoId: 'r' });
    expect(parsed).not.toHaveProperty('force');
    expect(Object.keys(schemas.PushRequest.shape)).not.toContain('force');
  });

  it('defaults both diff requests to git\'s own -U3', () => {
    expect(schemas.FileDiffRequest.parse({ repoId: 'r', path: 'a.ts' }).context).toBe(3);
    expect(
      schemas.CommitFileDiffRequest.parse({ repoId: 'r', sha: 'abc', path: 'a.ts' }).context,
    ).toBe(3);
  });

  it('bounds the diff context a renderer can ask for', () => {
    // `context` becomes a `-U` argument, so an unbounded value from the renderer
    // is an unbounded amount of work in main.
    expect(() =>
      schemas.FileDiffRequest.parse({ repoId: 'r', path: 'a.ts', context: 10 ** 9 }),
    ).toThrow();
    expect(() =>
      schemas.FileDiffRequest.parse({ repoId: 'r', path: 'a.ts', context: -1 }),
    ).toThrow();
  });

  it('keeps the commit diff request scoped to a sha, not to the index', () => {
    // Widening FileDiffRequest with a sha would leave `staged` conditionally
    // meaningful on it. Two requests, each with only fields that always apply.
    expect(Object.keys(schemas.CommitFileDiffRequest.shape)).not.toContain('staged');
    expect(() => schemas.CommitFileDiffRequest.parse({ repoId: 'r', path: 'a.ts' })).toThrow();
  });

  it('requires a full/partial hex sha for a blob-existence check, never a refname', () => {
    // The renderer's only caller passes `baseSha`, always a real sha — see
    // Phase 26 Theme H's "Fetch to compare" affordance.
    expect(() =>
      schemas.BlobExistsRequest.parse({ repoId: 'r', rev: 'main', path: 'a.png' }),
    ).toThrow();
    expect(
      schemas.BlobExistsRequest.parse({ repoId: 'r', rev: 'deadbee', path: 'a.png' }).rev,
    ).toBe('deadbee');
  });

  it('defaults fetch to pruning origin', () => {
    expect(schemas.FetchRequest.parse({ repoId: 'r' })).toMatchObject({
      remote: 'origin',
      prune: true,
    });
  });
});

describe('fs write contract (Phase 24)', () => {
  const base = { scope: 'repo' as const, repoId: 'r', relPath: 'a.ts' };
  const version = { mtimeMs: 1, size: 2 };

  it('reads carry an FsVersion on the text arm', () => {
    const parsed = schemas.FsReadFileResponse.parse({
      kind: 'text',
      content: 'x',
      size: 1,
      version,
    });
    expect(parsed).toMatchObject({ version });
  });

  it('every write request accepts repo scope and refuses claude-home', () => {
    expect(() =>
      schemas.FsWriteFileRequest.parse({ ...base, content: 'x', expectedVersion: version }),
    ).not.toThrow();
    expect(() =>
      schemas.FsWriteFileRequest.parse({
        ...base,
        scope: 'claude-home',
        content: 'x',
        expectedVersion: version,
      }),
    ).toThrow();

    expect(() => schemas.FsCreateRequest.parse({ ...base, kind: 'file' })).not.toThrow();
    expect(() =>
      schemas.FsCreateRequest.parse({ ...base, scope: 'claude-home', kind: 'file' }),
    ).toThrow();

    expect(() =>
      schemas.FsRenameRequest.parse({
        scope: 'repo',
        repoId: 'r',
        fromRelPath: 'a.ts',
        toRelPath: 'b.ts',
      }),
    ).not.toThrow();
    expect(() =>
      schemas.FsRenameRequest.parse({
        scope: 'claude-home',
        repoId: 'r',
        fromRelPath: 'a.ts',
        toRelPath: 'b.ts',
      }),
    ).toThrow();

    expect(() => schemas.FsDeleteRequest.parse(base)).not.toThrow();
    expect(() => schemas.FsDeleteRequest.parse({ ...base, scope: 'claude-home' })).toThrow();
  });

  it('rejects an empty relPath on every write request', () => {
    expect(() =>
      schemas.FsWriteFileRequest.parse({ ...base, relPath: '', content: 'x', expectedVersion: version }),
    ).toThrow();
    expect(() => schemas.FsCreateRequest.parse({ ...base, relPath: '', kind: 'file' })).toThrow();
    expect(() => schemas.FsDeleteRequest.parse({ ...base, relPath: '' })).toThrow();
    expect(() =>
      schemas.FsRenameRequest.parse({ scope: 'repo', repoId: 'r', fromRelPath: '', toRelPath: 'b.ts' }),
    ).toThrow();
  });

  it('rejects a NUL byte in a write relPath', () => {
    expect(() =>
      schemas.FsWriteFileRequest.parse({
        ...base,
        relPath: 'a\0.ts',
        content: 'x',
        expectedVersion: version,
      }),
    ).toThrow();
  });

  it('constrains fsCreate to file or directory', () => {
    expect(schemas.FsCreateRequest.parse({ ...base, kind: 'directory' }).kind).toBe('directory');
    expect(() => schemas.FsCreateRequest.parse({ ...base, kind: 'symlink' })).toThrow();
  });

  it('fsRename carries independent from/to paths, not a single relPath', () => {
    expect(Object.keys(schemas.FsRenameRequest.shape)).toEqual(
      expect.arrayContaining(['fromRelPath', 'toRelPath']),
    );
    expect(Object.keys(schemas.FsRenameRequest.shape)).not.toContain('relPath');
  });

  it('requires an expectedVersion to overwrite a file', () => {
    expect(() => schemas.FsWriteFileRequest.parse({ ...base, content: 'x' })).toThrow();
  });

  it('reports a stale write as a GitOpResult error with a matchable code', () => {
    const result = schemas.OpResponse.parse({
      ok: false,
      kind: 'error',
      message: 'the file changed on disk',
      code: 'stale-write',
    });
    expect(result).toMatchObject({ ok: false, code: 'stale-write' });
  });

  it('does not grow ConflictOp for a stale write', () => {
    expect(() =>
      schemas.OpResponse.parse({ ok: false, kind: 'conflict', op: 'stale-write', files: [] }),
    ).toThrow();
  });
});

describe('fs read-only reads for the delete confirm + reveal (Phase 24 Theme C)', () => {
  const base = { scope: 'repo' as const, repoId: 'r', relPath: 'a.ts' };

  it('FsDirStatsRequest and ShowItemInFolderRequest are repo-scoped like the writes', () => {
    expect(() => schemas.FsDirStatsRequest.parse(base)).not.toThrow();
    expect(() => schemas.FsDirStatsRequest.parse({ ...base, scope: 'claude-home' })).toThrow();
    expect(() => schemas.ShowItemInFolderRequest.parse(base)).not.toThrow();
    expect(() => schemas.ShowItemInFolderRequest.parse({ ...base, scope: 'claude-home' })).toThrow();
  });

  it('FsDirStatsRequest allows an empty relPath — the scope root itself', () => {
    expect(() => schemas.FsDirStatsRequest.parse({ ...base, relPath: '' })).not.toThrow();
  });

  it('FsDirStatsResponse carries a truncated flag on its ok arm', () => {
    const parsed = schemas.FsDirStatsResponse.parse({
      ok: true,
      fileCount: 3,
      totalBytes: 100,
      truncated: false,
    });
    expect(parsed).toMatchObject({ fileCount: 3, truncated: false });
    expect(() =>
      schemas.FsDirStatsResponse.parse({ ok: true, fileCount: 3, totalBytes: 100 }),
    ).toThrow();
  });

  it('ShowItemInFolderResponse is a hand-off outcome, not a GitOpResult', () => {
    expect(schemas.ShowItemInFolderResponse.parse({ ok: false, message: 'nope' })).toMatchObject({
      ok: false,
    });
    expect(schemas.ShowItemInFolderResponse.parse({ ok: true })).toEqual({ ok: true });
  });
});

describe('OpenExternalRequest', () => {
  it.each(['https://github.com/o/r', 'http://localhost:3000/x', 'mailto:dev@example.com'])(
    'accepts %s',
    (url) => {
      expect(schemas.OpenExternalRequest.parse({ url }).url).toBe(url);
    },
  );

  it.each([
    // `openExternal` hands the scheme to the OS's registered handler, so each of
    // these is a real capability the renderer must not be able to reach for.
    ['a local file', 'file:///etc/passwd'],
    ['script execution', 'javascript:alert(1)'],
    ['an inline payload', 'data:text/html,<script>alert(1)</script>'],
    ['an SMB share', 'smb://attacker.example/share'],
    ['a custom app scheme', 'ms-msdt:/id/PCWDiagnostic'],
    ['a bare host', 'github.com/o/r'],
    ['a relative path', '/etc/passwd'],
    // The WHATWG parser strips leading whitespace and control characters before
    // reading the scheme, so this is `javascript:` by the time anything sees it.
    ['whitespace-smuggled script execution', ' \njavascript:alert(1)'],
  ])('rejects %s', (_label, url) => {
    expect(() => schemas.OpenExternalRequest.parse({ url })).toThrow();
  });

  it('rejects a protocol whose prefix is on the allow-list', () => {
    // `https:` is allowed; `httpsx:` merely starts with it. The check compares
    // the parsed protocol exactly rather than testing the raw string's prefix.
    expect(schemas.isOpenableExternally('httpsx://evil.example')).toBe(false);
  });

  it('normalises to the parsed href, so main opens what was validated', () => {
    // If main passed the caller's raw string on instead, the string the OS
    // receives would be one this validation never actually inspected.
    expect(schemas.normalizeExternalUrl(' https://ok.example')).toBe('https://ok.example/');
    expect(schemas.normalizeExternalUrl('nope')).toBeNull();
  });
});

describe('forge schemas', () => {
  it('caps a listing so a sidebar section cannot spawn an unbounded gh call', () => {
    expect(schemas.ForgeRunsRequest.parse({ repoId: 'r' }).limit).toBe(20);
    expect(() => schemas.ForgePullsRequest.parse({ repoId: 'r', limit: 500 })).toThrow();
    expect(() => schemas.ForgeRunsRequest.parse({ repoId: 'r', limit: 0 })).toThrow();
  });

  it('leaves branch optional — omitted means every branch', () => {
    expect(schemas.ForgeRunsRequest.parse({ repoId: 'r' }).branch).toBeUndefined();
    expect(schemas.ForgeRunsRequest.parse({ repoId: 'r', branch: 'main' }).branch).toBe('main');
  });

  it('keeps an unfinished run distinguishable from a failed one', () => {
    // The whole point of a nullable conclusion: defaulting it to anything
    // would paint a queued run with a verdict nobody has reached.
    const parsed = schemas.ForgeRunsResponse.parse({
      cli: { reason: 'ready' },
      runs: [
        {
          id: '1',
          name: 'CI',
          status: 'queued',
          createdAt: '2026-08-26T10:00:00Z',
          url: 'https://github.com/o/r/actions/runs/1',
        },
      ],
    });
    expect(parsed.runs[0]?.conclusion).toBeNull();
    expect(parsed.error).toBeNull();
  });

  it('lets an empty listing and an unavailable CLI stay different answers', () => {
    const ready = schemas.ForgePullsResponse.parse({ cli: { reason: 'ready' } });
    const missing = schemas.ForgePullsResponse.parse({
      cli: { reason: 'not-installed', hint: 'Install the GitHub CLI.' },
    });
    expect(ready.pulls).toEqual([]);
    expect(missing.pulls).toEqual([]);
    // Same empty list, different reason — which is what the envelope buys.
    expect(ready.cli.reason).not.toBe(missing.cli.reason);
  });

  it('rejects a forge status with a reason it cannot render', () => {
    expect(() => schemas.ForgeCliStatusResponse.parse({ reason: 'probably-fine' })).toThrow();
  });

  it('keeps "issues are off" and "the call failed" apart', () => {
    const off = schemas.ForgeIssuesResponse.parse({ cli: { reason: 'ready' }, disabled: true });
    const broke = schemas.ForgeIssuesResponse.parse({
      cli: { reason: 'ready' },
      error: 'HTTP 502',
    });
    // Both are empty listings; only one of them is worth a red card.
    expect(off.issues).toEqual([]);
    expect(broke.issues).toEqual([]);
    expect(off.disabled).toBe(true);
    expect(off.error).toBeNull();
    expect(broke.disabled).toBe(false);
  });

  it('refuses a run id that is not a run id', () => {
    // The value is spliced into a shell command line. `shellQuote` makes that
    // safe; this makes it safe twice, and cheaply.
    expect(() => schemas.ForgeRunDetailRequest.parse({ repoId: 'r', runId: '123' })).not.toThrow();
    expect(() => schemas.ForgeRunDetailRequest.parse({ repoId: 'r', runId: '1; rm -rf /' })).toThrow();
    expect(() => schemas.ForgeRunLogRequest.parse({ repoId: 'r', runId: '' })).toThrow();
  });

  it('caps a log by default and makes the whole thing opt-in', () => {
    const capped = schemas.ForgeRunLogRequest.parse({ repoId: 'r', runId: '7' });
    expect(capped.full).toBe(false);
    // A truncated log always says how much it dropped — the shape has no way
    // to express "short" without also expressing "and here is what is missing".
    const log = schemas.ForgeRunLogResponse.parse({
      cli: { reason: 'ready' },
      log: { lines: ['a'], truncated: true, omittedLines: 400, totalBytes: 9_000_000 },
    });
    expect(log.log?.omittedLines).toBe(400);
    expect(log.log?.complete).toBe(false);
  });

  it('lets a Phase 17 run payload keep parsing after Theme C widened it', () => {
    // Every field Theme C added is nullable with a default, so a cached run
    // from before this phase still parses — and draws the columns it can.
    const old = ForgeRunSchema.parse({
      id: '1',
      name: 'CI',
      status: 'completed',
      conclusion: 'success',
      createdAt: '2026-01-01T00:00:00Z',
      url: 'https://github.com/o/r/actions/runs/1',
    });
    expect(old.workflowId).toBeNull();
    expect(old.event).toBeNull();
  });

  it('bounds a pull-request number to a positive integer', () => {
    // The value is spliced into the `gh` command line main builds. Rejecting
    // anything else here means main never has to trust the quoting alone —
    // the same rule `RunId`'s digits-only regex expresses for run ids.
    expect(() => schemas.ForgePullDetailRequest.parse({ repoId: 'r', number: 42 })).not.toThrow();
    expect(() => schemas.ForgePullFilesRequest.parse({ repoId: 'r', number: 0 })).toThrow();
    expect(() => schemas.ForgePullFilesRequest.parse({ repoId: 'r', number: 1.5 })).toThrow();
    expect(() =>
      schemas.ForgePullCommentsRequest.parse({ repoId: 'r', number: '42; rm -rf /' }),
    ).toThrow();
  });

  it('keeps "no diff" and "an empty diff" as different answers', () => {
    // `files: null` is a pull request whose patch could not be read; a `files`
    // object with an empty array is one that genuinely changes nothing. The UI
    // says different things for each, so the envelope has to hold both.
    const unread = schemas.ForgePullFilesResponse.parse({ cli: { reason: 'ready' } });
    expect(unread.files).toBeNull();

    const empty = schemas.ForgePullFilesResponse.parse({
      cli: { reason: 'ready' },
      files: { files: [] },
    });
    expect(empty.files?.files).toEqual([]);
    expect(empty.files?.truncated).toBe(false);
  });

  it('defaults every withheld field of a PR detail rather than rejecting it', () => {
    const detail = schemas.ForgePullDetailResponse.parse({
      cli: { reason: 'ready' },
      detail: {
        pull: {
          number: 7,
          title: 'Bare',
          state: 'open',
          headBranch: 'b',
          url: 'https://github.com/o/r/pull/7',
        },
      },
    });
    expect(detail.detail?.headSha).toBeNull();
    expect(detail.detail?.body).toBe('');
    // Withheld line stats are unknown, not zero: a forge that reports none must not read +0 −0.
    expect(detail.detail?.additions).toBeNull();
    expect(detail.detail?.deletions).toBeNull();
    expect(detail.detail?.changedFiles).toBeNull();
  });

  it('bounds every field of a review-comment request', () => {
    const valid = {
      repoId: 'r1',
      number: 42,
      commitId: 'a'.repeat(40),
      path: 'src/app.tsx',
      line: 12,
      body: 'A note.',
    };
    // `side` defaults rather than being required — v1 writes only the right side.
    expect(schemas.ForgeReviewCommentRequest.parse(valid).side).toBe('RIGHT');

    // A short or upper-case sha is not a sha. GitHub anchors the comment to a
    // commit, and a rejected one here beats a comment attached to whatever the
    // API decides is current.
    expect(() =>
      schemas.ForgeReviewCommentRequest.parse({ ...valid, commitId: 'abc123' }),
    ).toThrow();
    expect(() =>
      schemas.ForgeReviewCommentRequest.parse({ ...valid, commitId: 'A'.repeat(40) }),
    ).toThrow();

    // An empty comment is not a comment, and GitHub would reject it anyway.
    expect(() => schemas.ForgeReviewCommentRequest.parse({ ...valid, body: '' })).toThrow();
    // Line numbers are 1-based and positive.
    expect(() => schemas.ForgeReviewCommentRequest.parse({ ...valid, line: 0 })).toThrow();
    // LEFT is readable but not writable in v1 — the schema is where that holds.
    expect(() => schemas.ForgeReviewCommentRequest.parse({ ...valid, side: 'LEFT' })).toThrow();
  });

  it('keeps a comment id digits-only and a thread id url-safe', () => {
    // Both are spliced into a `gh` command line. `shellQuote` already makes
    // that safe; rejecting the wrong shape here means main never has to rely on
    // the quoting alone — the same rule `RunId` follows.
    expect(() =>
      schemas.ForgeReviewReplyRequest.parse({
        repoId: 'r1',
        number: 1,
        commentId: '123; rm -rf /',
        body: 'x',
      }),
    ).toThrow();

    expect(() =>
      schemas.ForgeResolveThreadRequest.parse({
        repoId: 'r1',
        threadId: "PRRT_'; echo '",
        resolved: true,
      }),
    ).toThrow();
    expect(
      schemas.ForgeResolveThreadRequest.parse({
        repoId: 'r1',
        threadId: 'PRRT_kwDODKw3uc6ai8rw',
        resolved: false,
      }).resolved,
    ).toBe(false);
  });

  it('allows only a bare approval, never a bodiless comment or refusal', () => {
    // GitHub documents `body` as required for REQUEST_CHANGES *and* COMMENT, so
    // the contract refuses both — and the composer's disabled Submit button
    // agrees with it, rather than the user discovering the COMMENT half from a
    // failed subprocess.
    for (const event of ['REQUEST_CHANGES', 'COMMENT'] as const) {
      expect(() =>
        schemas.ForgePullReviewRequest.parse({ repoId: 'r1', number: 1, event, body: '   ' }),
      ).toThrow();
      expect(
        schemas.ForgePullReviewRequest.parse({ repoId: 'r1', number: 1, event, body: 'said' })
          .body,
      ).toBe('said');
    }
    expect(
      schemas.ForgePullReviewRequest.parse({ repoId: 'r1', number: 1, event: 'APPROVE' }).body,
    ).toBe('');
    // A discussion comment with nothing in it is meaningless, and that rule is
    // ours rather than GitHub's — hence the separate schema and the trim.
    expect(() =>
      schemas.ForgePullCommentRequest.parse({ repoId: 'r1', number: 1, body: '  ' }),
    ).toThrow();
  });

  it('never defaults a merge method', () => {
    // Picking one for the caller would mean the app could squash a history the
    // user meant to preserve because a field went unset.
    expect(() => schemas.ForgePullMergeRequest.parse({ repoId: 'r1', number: 1 })).toThrow();
    expect(
      schemas.ForgePullMergeRequest.parse({ repoId: 'r1', number: 1, method: 'squash' }).method,
    ).toBe('squash');
  });

  it('refuses a reviewer that could not be a GitHub login', () => {
    expect(() =>
      schemas.ForgePullRequestReviewRequest.parse({
        repoId: 'r1',
        number: 1,
        reviewers: ["octo'; rm -rf /"],
      }),
    ).toThrow();
    // An empty list is a request that asks nobody for anything.
    expect(() =>
      schemas.ForgePullRequestReviewRequest.parse({ repoId: 'r1', number: 1, reviewers: [] }),
    ).toThrow();
    expect(
      schemas.ForgePullRequestReviewRequest.parse({
        repoId: 'r1',
        number: 1,
        reviewers: ['octo-cat', 'hubot'],
      }).reviewers,
    ).toEqual(['octo-cat', 'hubot']);
  });

  it('re-runs every job unless the narrower flag is asked for', () => {
    expect(
      schemas.ForgeRunRerunRequest.parse({ repoId: 'r1', runId: '9001' }).failedOnly,
    ).toBe(false);
    // Same digits-only run id every read channel takes — it reaches a command line.
    expect(() =>
      schemas.ForgeRunRerunRequest.parse({ repoId: 'r1', runId: '9001; whoami' }),
    ).toThrow();
  });

  it('has a request schema for every forge channel', () => {
    // The same guard the pty/terminal table applies: a forge channel added
    // without a schema is unvalidated input reaching a subprocess.
    const expected: Record<string, string[]> = {
      forgeCliStatus: ['ForgeCliStatusRequest', 'ForgeCliStatusResponse'],
      forgeRuns: ['ForgeRunsRequest', 'ForgeRunsResponse'],
      forgePulls: ['ForgePullsRequest', 'ForgePullsResponse'],
      forgeIssues: ['ForgeIssuesRequest', 'ForgeIssuesResponse'],
      forgeIssueDetail: ['ForgeIssueDetailRequest', 'ForgeIssueDetailResponse'],
      forgeIssueComments: ['ForgeIssueCommentsRequest', 'ForgeIssueCommentsResponse'],
      forgeRunDetail: ['ForgeRunDetailRequest', 'ForgeRunDetailResponse'],
      forgeRunLog: ['ForgeRunLogRequest', 'ForgeRunLogResponse'],
      forgeWorkflows: ['ForgeWorkflowsRequest', 'ForgeWorkflowsResponse'],
      forgePullDetail: ['ForgePullDetailRequest', 'ForgePullDetailResponse'],
      forgePullFiles: ['ForgePullFilesRequest', 'ForgePullFilesResponse'],
      forgePullComments: ['ForgePullCommentsRequest', 'ForgePullCommentsResponse'],
      forgePullThreads: ['ForgePullThreadsRequest', 'ForgePullThreadsResponse'],
      /*
        The nine writes (Phase 20 Themes E, F and G), and the reason this guard
        matters more for them than for anything above: an unvalidated *read*
        returns the wrong data, while an unvalidated write changes state on
        somebody's pull request with a payload the renderer chose.
      */
      forgeReviewComment: ['ForgeReviewCommentRequest', 'ForgeReviewCommentResponse'],
      forgeReviewReply: ['ForgeReviewReplyRequest', 'ForgeReviewReplyResponse'],
      forgeResolveThread: ['ForgeResolveThreadRequest', 'ForgeResolveThreadResponse'],
      forgePullReview: ['ForgePullReviewRequest', 'ForgePullReviewResponse'],
      forgePullComment: ['ForgePullCommentRequest', 'ForgePullCommentResponse'],
      forgePullMerge: ['ForgePullMergeRequest', 'ForgePullMergeResponse'],
      forgePullRequestReview: [
        'ForgePullRequestReviewRequest',
        'ForgePullRequestReviewResponse',
      ],
      forgePullReady: ['ForgePullReadyRequest', 'ForgePullReadyResponse'],
      forgeRunRerun: ['ForgeRunRerunRequest', 'ForgeRunRerunResponse'],
      /* Phase 54 Theme G — the two issue writes, and only two. */
      forgeIssueComment: ['ForgeIssueCommentRequest', 'ForgeIssueCommentResponse'],
      forgeIssueSetState: ['ForgeIssueSetStateRequest', 'ForgeIssueSetStateResponse'],
      /*
        GitHub ProjectV2 (Phase 40 Theme A) — its own `forge-project:`
        namespace, but still swept by this guard since every key here starts
        with `forge`.
      */
      forgeProjectList: ['ForgeProjectListRequest', 'ForgeProjectListResponse'],
      forgeProjectItems: ['ForgeProjectItemsRequest', 'ForgeProjectItemsResponse'],
      forgeProjectFields: ['ForgeProjectFieldsRequest', 'ForgeProjectFieldsResponse'],
      forgeProjectSetField: ['ForgeProjectSetFieldRequest', 'ForgeProjectSetFieldResponse'],
      forgeProjectAddItem: ['ForgeProjectAddItemRequest', 'ForgeProjectAddItemResponse'],
      forgeProjectClearField: ['ForgeProjectClearFieldRequest', 'ForgeProjectClearFieldResponse'],
      /*
        Phase 95 Theme D — issue and project CRUD, and the dependency link
        (native where a provider has one, a `Blocked by #N` body line where
        it does not). Every one of these dispatches through `ForgeAdapter`,
        never `gh-*.ts` directly — see `forge-handlers.ts`/
        `forge-project-handlers.ts`'s own docblocks.
      */
      forgeIssueCreate: ['ForgeIssueCreateRequest', 'ForgeIssueCreateResponse'],
      forgeIssueEdit: ['ForgeIssueEditRequest', 'ForgeIssueEditResponse'],
      forgeIssueDelete: ['ForgeIssueDeleteRequest', 'ForgeIssueDeleteResponse'],
      forgeIssuesLink: ['ForgeIssuesLinkRequest', 'ForgeIssuesLinkResponse'],
      forgeIssuesUnlink: ['ForgeIssuesUnlinkRequest', 'ForgeIssuesUnlinkResponse'],
      forgeProjectCreate: ['ForgeProjectCreateRequest', 'ForgeProjectCreateResponse'],
      forgeProjectEdit: ['ForgeProjectEditRequest', 'ForgeProjectEditResponse'],
      forgeProjectDelete: ['ForgeProjectDeleteRequest', 'ForgeProjectDeleteResponse'],
      forgeProjectAddDraftItem: ['ForgeProjectAddDraftItemRequest', 'ForgeProjectAddDraftItemResponse'],
      forgeProjectRemoveItem: ['ForgeProjectRemoveItemRequest', 'ForgeProjectRemoveItemResponse'],
      // Phase 84 Theme C — interest-based polling. `onChanged` carries no
      // request schema of its own (it is `EVENT_CHANNELS.forgeChanged`, swept
      // by the dedicated describe block below), so only the two subscribe
      // verbs are covered here.
      // The graph's CI column — runs for a batch of visible commits.
      forgeCommitRuns: ['ForgeCommitRunsRequest', 'ForgeCommitRunsResponse'],
      forgeSubscribe: ['ForgeSubscribeRequest'],
      forgeUnsubscribe: ['ForgeUnsubscribeRequest'],
      // The account registry (Phase 90 Theme B) — repo-agnostic, machine-wide
      // identity, but still swept here since every key starts with `forge`.
      forgeAccounts: ['ForgeAccountsRequest', 'ForgeAccountsResponse'],
      forgeAccountAdd: ['ForgeAccountAddRequest', 'ForgeAccountAddResponse'],
      forgeAccountRemove: ['ForgeAccountRemoveRequest', 'ForgeAccountRemoveResponse'],
      forgeAccountSwitch: ['ForgeAccountSwitchRequest', 'ForgeAccountSwitchResponse'],
      forgeCapabilities: ['ForgeCapabilitiesRequest', 'ForgeCapabilitiesResponse'],
      // The reachable-repos listing (Theme C) — the repo picker's
      // clone-or-open list.
      forgeAccountReachableRepos: [
        'ForgeAccountReachableReposRequest',
        'ForgeAccountReachableReposResponse',
      ],
      // Midnite Git (Phase 119 Theme C) — one `op` union; each op's result is a `GitOpResult`.
      forgeHost: ['ForgeHostOpRequest'],
    };
    const channelKeys = Object.keys(CHANNELS).filter((key) => key.startsWith('forge'));
    expect(channelKeys.sort()).toEqual(Object.keys(expected).sort());
    for (const names of Object.values(expected)) {
      for (const name of names) expect(schemas).toHaveProperty(name);
    }
  });
});

describe('metrics schemas', () => {
  it('accepts a sample carrying nothing but a timestamp', () => {
    // A machine where every probe failed is a valid sample, not an error. The
    // renderer renders no readouts at all for it, which is the honest answer.
    expect(() => schemas.MetricsSampleEvent.parse({ at: 1 })).not.toThrow();
  });

  it('keeps "unreadable" and "zero" as different answers, all the way down', () => {
    const absent = schemas.MetricsSampleEvent.parse({ at: 1, cpu: 40 });
    const zero = schemas.MetricsSampleEvent.parse({ at: 1, cpu: 40, gpu: 0 });
    expect(absent.gpu).toBeUndefined();
    expect(zero.gpu).toBe(0);
    // Distinguishable by presence, not by value — which is what lets the chart
    // drop the series instead of drawing a flat zero line.
    expect('gpu' in absent).toBe(false);
    expect('gpu' in zero).toBe(true);
  });

  it('rejects a percentage outside 0-100', () => {
    expect(() => schemas.MetricsSampleEvent.parse({ at: 1, cpu: 101 })).toThrow();
    expect(() => schemas.MetricsSampleEvent.parse({ at: 1, memory: -1 })).toThrow();
  });

  it('omits load1 rather than reporting win32\'s hard-coded zero', () => {
    // libuv returns [0,0,0] on win32; the field being optional is what keeps
    // that from reading as a genuinely idle machine.
    const parsed = schemas.MetricsSampleEvent.parse({ at: 1, cpuInfo: { cores: 8 } });
    expect(parsed.cpuInfo?.load1).toBeUndefined();
  });

  it('bounds the cadence the renderer may ask for', () => {
    // The floor matters: the GPU probe spawns a subprocess per tick, so a
    // renderer bug asking for 10ms would fork-bomb the machine.
    expect(() => schemas.MetricsStartRequest.parse({ intervalMs: 10 })).toThrow();
    expect(() => schemas.MetricsStartRequest.parse({ intervalMs: 600_000 })).toThrow();
    expect(schemas.MetricsStartRequest.parse({ intervalMs: 2_000 }).intervalMs).toBe(2_000);
  });

  it('offers both cadences inside the bounds it enforces', () => {
    for (const interval of [METRICS_ACTIVE_INTERVAL_MS, METRICS_IDLE_INTERVAL_MS]) {
      expect(() => schemas.MetricsStartRequest.parse({ intervalMs: interval })).not.toThrow();
    }
  });

  it('reports which metrics a sample actually carries', () => {
    expect(metricsPresent({ at: 1, cpu: 10, gpu: 0 })).toEqual(['cpu', 'gpu']);
    expect(metricsPresent({ at: 1 })).toEqual([]);
  });

  it('covers every metrics channel with a schema', () => {
    const expected: Record<string, string[]> = {
      metricsStart: ['MetricsStartRequest'],
      // `stop` carries no payload at all — there is nothing to validate.
      metricsStop: ['SendVoidSchema'],
      metricsSample: ['MetricsSampleEvent'],
    };
    const channelKeys = [...Object.keys(CHANNELS), ...Object.keys(EVENT_CHANNELS)].filter((key) =>
      key.startsWith('metrics'),
    );
    expect(channelKeys.sort()).toEqual(Object.keys(expected).sort());
    for (const names of Object.values(expected)) {
      for (const name of names) expect(schemas).toHaveProperty(name);
    }
  });
});

describe('optimizer contract (Phase 59, 73)', () => {
  it('covers every optimizer channel with a schema', () => {
    const expected: Record<string, string[]> = {
      optimizerScan: ['OptimizerScanRequest', 'OptimizerScanResponse'],
      optimizerScanProgress: ['OptimizerScanProgressEventSchema'],
      optimizerClean: ['OptimizerCleanRequest', 'OptimizerCleanResponse'],
      // `processes`/`gpu` are payload-free (`handleBare`) — only a response schema.
      optimizerProcesses: ['OptimizerProcessesResponse'],
      optimizerKill: ['OptimizerKillRequest', 'OptimizerKillResponse'],
      optimizerGpu: ['OptimizerGpuResponse'],
      // Phase 74's Trash pair — payload-free, response-only.
      optimizerTrashSummary: ['OptimizerTrashSummaryResponse'],
      optimizerTrashEmpty: ['OptimizerTrashEmptyResponse'],
      // Phase 73's parallel system-cache contract — never merged with the
      // repo-scoped channels above (see `domain/system-optimizer.ts`).
      optimizerSystemCatalogue: ['OptimizerSystemCatalogueResponse'],
      optimizerSystemScan: ['OptimizerSystemScanRequest', 'OptimizerSystemScanResponse'],
      optimizerSystemScanProgress: ['OptimizerSystemScanProgressEventSchema'],
      optimizerSystemClean: ['OptimizerSystemCleanRequest', 'OptimizerSystemCleanResponse'],
      optimizerSystemReclaim: ['OptimizerSystemReclaimRequest', 'OptimizerSystemReclaimResponse'],
      optimizerBrokerSweepPlan: ['OptimizerBrokerSweepPlanResponse'],
      optimizerBrokerSweep: ['OptimizerBrokerSweepRequest', 'OptimizerBrokerSweepResponse'],
      optimizerFreeRamPlan: ['OptimizerFreeRamPlanResponse'],
      optimizerFreeRam: ['OptimizerFreeRamRequest', 'OptimizerFreeRamResponse'],
      // Main -> preload only, no payload.
      optimizerClearRendererCache: ['SendVoidSchema'],
    };
    const channelKeys = [...Object.keys(CHANNELS), ...Object.keys(EVENT_CHANNELS)].filter((key) =>
      key.startsWith('optimizer'),
    );
    expect(channelKeys.sort()).toEqual(Object.keys(expected).sort());
    for (const names of Object.values(expected)) {
      for (const name of names) expect(schemas).toHaveProperty(name);
    }
  });
});

describe('window contract (Phase 55)', () => {
  it('covers every window channel with a schema', () => {
    const expected: Record<string, string[]> = {
      // Pre-existing chrome channels (Phase 81) — no payload of their own
      // except `windowState`'s response and `windowStateChanged`'s event.
      windowMinimize: ['SendVoidSchema'],
      windowMaximizeToggle: ['SendVoidSchema'],
      windowClose: ['SendVoidSchema'],
      windowState: ['WindowStateSchema'],
      windowSetBackground: ['WindowSetBackgroundRequest'],
      windowReload: ['WindowReloadRequest'],
      windowZoom: ['WindowZoomRequest'],
      windowStateChanged: ['WindowStateSchema'],
      // Multi-window (Phase 55).
      windowDetach: ['WindowDetachRequest'],
      windowDock: ['WindowDockRequest'],
      windowList: ['WindowListResponse'],
      windowFocusRole: ['WindowFocusRoleRequest'],
      windowsChanged: ['WindowsChangedEvent'],
      windowRelay: ['WindowRelayMessage'],
      windowRelayed: ['WindowRelayMessage'],
      // Phase 84 Theme D: a window reporting which repo it shows.
      windowReportRepo: ['WindowReportRepoRequest'],
    };
    const channelKeys = [...Object.keys(CHANNELS), ...Object.keys(EVENT_CHANNELS)].filter((key) =>
      key.startsWith('window'),
    );
    expect(channelKeys.sort()).toEqual(Object.keys(expected).sort());
    for (const names of Object.values(expected)) {
      for (const name of names) expect(schemas).toHaveProperty(name);
    }
  });

  it('covers the Phase 84 Theme B/C settings-sync and sync-status channels with a schema', () => {
    const expected: Record<string, string[]> = {
      settingsSync: ['SettingsSyncRequest'],
      syncStatus: ['SyncStatusEventPayload'],
      forgeChanged: ['ForgeChangedEventPayload'],
    };
    const channelKeys = [
      ...Object.keys(CHANNELS).filter((key) => key === 'settingsSync'),
      ...Object.keys(EVENT_CHANNELS).filter((key) => key === 'syncStatus' || key === 'forgeChanged'),
    ];
    expect(channelKeys.sort()).toEqual(Object.keys(expected).sort());
    for (const names of Object.values(expected)) {
      for (const name of names) expect(schemas).toHaveProperty(name);
    }
  });

  it('WindowRoleSchema accepts exactly the declared popout roles plus main', () => {
    expect(schemas.WindowDetachRequest.safeParse({ role: 'terminal' }).success).toBe(true);
    // The fifth panel role (Phase 79 Theme C) — the companion detaches like
    // the Loops panel it docks beside, not like a page.
    expect(schemas.WindowDetachRequest.safeParse({ role: 'companion' }).success).toBe(true);
    expect(schemas.WindowDetachRequest.safeParse({ role: 'main' }).success).toBe(true);
    expect(schemas.WindowDetachRequest.safeParse({ role: 'bogus' }).success).toBe(false);
  });
});

describe('ui.* MCP tools contract (Phase 81 Theme F)', () => {
  it('covers the companion UI request/reply channel pair with a schema', () => {
    const expected: Record<string, string[]> = {
      companionUiRequest: ['CompanionUiRequestSchema'],
      companionUiReply: ['CompanionUiReplySchema'],
    };
    const channelKeys = [...Object.keys(CHANNELS), ...Object.keys(EVENT_CHANNELS)].filter(
      (key) => key.startsWith('companionUi'),
    );
    expect(channelKeys.sort()).toEqual(Object.keys(expected).sort());
    for (const names of Object.values(expected)) {
      for (const name of names) expect(schemas).toHaveProperty(name);
    }
  });

  it('CompanionUiActionSchema accepts the three action kinds and refuses an unknown command id', () => {
    expect(schemas.CompanionUiActionSchema.safeParse({ kind: 'state' }).success).toBe(true);
    expect(schemas.CompanionUiActionSchema.safeParse({ kind: 'navigate', view: 'graph' }).success).toBe(
      true,
    );
    expect(
      schemas.CompanionUiActionSchema.safeParse({
        kind: 'navigate',
        view: 'graph',
        page: 'appearance',
        issue: 4,
      }).success,
    ).toBe(true);
    expect(schemas.CompanionUiActionSchema.safeParse({ kind: 'navigate', view: 'bogus' }).success).toBe(
      false,
    );
    expect(
      schemas.CompanionUiActionSchema.safeParse({ kind: 'command', id: 'sync.fetch' }).success,
    ).toBe(true);
    expect(
      schemas.CompanionUiActionSchema.safeParse({ kind: 'command', id: 'not.a.real.id' }).success,
    ).toBe(false);
  });

  it('CompanionUiReplySchema round-trips a success value per action kind', () => {
    const value = { did: 'navigated' as const, view: 'graph' as const };
    expect(
      schemas.CompanionUiReplySchema.safeParse({ id: 'r1', result: { ok: true, value } }).success,
    ).toBe(true);
    expect(
      schemas.CompanionUiReplySchema.safeParse({
        id: 'r2',
        result: { ok: false, kind: 'error', message: 'the window did not answer' },
      }).success,
    ).toBe(true);
  });

  it('McpGetResponse/McpSetRequest carry the allowUi and allowGateDecide switches introduced beside enabled', () => {
    expect(
      schemas.McpGetResponse.safeParse({
        enabled: false,
        running: false,
        socketPath: null,
        shimPath: null,
        allowUi: false,
        allowGateDecide: false,
        allowModels: false,
        allowGames: false,
        allowTerrains: false,
        allowSprites: false,
        allowMaps: false,
        allowMusic: false,
        allowCompanionSettings: false,
        allowSettings: false,
      }).success,
    ).toBe(true);
    expect(schemas.McpSetRequest.safeParse({ allowCompanionSettings: true }).success).toBe(true);
    expect(schemas.McpSetRequest.safeParse({ allowModels: true }).success).toBe(true);
    expect(schemas.McpSetRequest.safeParse({ allowGames: true }).success).toBe(true);
    expect(schemas.McpSetRequest.safeParse({ allowTerrains: true }).success).toBe(true);
    expect(schemas.McpSetRequest.safeParse({ allowUi: true }).success).toBe(true);
    expect(schemas.McpSetRequest.safeParse({ allowGateDecide: true }).success).toBe(true);
    expect(schemas.McpSetRequest.safeParse({}).success).toBe(true);
  });
});

describe('stats schemas', () => {
  it('defaults to the 90-day window and to churn off', () => {
    // Churn off by default is the load-bearing half: `--numstat` makes git diff
    // every commit rather than read commit objects, so a caller that forgets to
    // ask should get the cheap traversal, not the expensive one.
    const parsed = schemas.StatsSummaryRequest.parse({ repoId: 'r' });
    expect(parsed.window).toBe('90d');
    expect(parsed.withChurn).toBe(false);
  });

  it('takes a repoId only — never a path', () => {
    // The forge-handlers rule: main resolves the checkout itself, so the
    // renderer cannot point a history traversal at an arbitrary directory.
    expect(Object.keys(schemas.StatsSummaryRequest.shape)).toEqual([
      'repoId',
      'window',
      'withChurn',
    ]);
  });

  it('rejects an empty repoId and an unknown window', () => {
    expect(() => schemas.StatsSummaryRequest.parse({ repoId: '' })).toThrow();
    expect(() => schemas.StatsSummaryRequest.parse({ repoId: 'r', window: '5y' })).toThrow();
  });

  it('accepts every window the domain offers', () => {
    for (const window of Object.keys(STATS_WINDOW_DAYS)) {
      expect(() => schemas.StatsSummaryRequest.parse({ repoId: 'r', window })).not.toThrow();
    }
  });

  it('keeps "churn not requested" distinct from "no files changed"', () => {
    // Null, not an empty table — the widget renders the two differently.
    const base = {
      repoId: 'r',
      window: '90d',
      generatedAt: 1,
      truncated: false,
      commitsScanned: 0,
      calendar: [],
      contributors: [],
      activity: [],
      timeline: [],
      health: {
        localBranches: 0,
        remoteBranches: 0,
        tags: 0,
        staleByAge: 0,
        mergedBranches: 0,
        oldestUnmergedAt: null,
        sizeBytes: null,
        looseObjects: null,
      },
    };
    expect(schemas.StatsSummaryResponse.parse({ ...base, churn: null }).churn).toBeNull();
    expect(
      schemas.StatsSummaryResponse.parse({ ...base, churn: { files: [], withheld: 0 } }).churn,
    ).toEqual({ files: [], withheld: 0 });
  });

  it('requires a calendar date to be an actual YYYY-MM-DD', () => {
    // The heatmap keys cells on this string; a stray ISO timestamp would draw
    // a cell nobody can look up.
    expect(() => CalendarDaySchema.parse({ date: '2024-3-5', count: 1 })).toThrow();
    expect(() => CalendarDaySchema.parse({ date: '2024-03-05T00:00:00Z', count: 1 })).toThrow();
    expect(CalendarDaySchema.parse({ date: '2024-03-05', count: 1 }).date).toBe('2024-03-05');
  });

  it('lets a contributor report null line counts', () => {
    const parsed = ContributorStatSchema.parse({
      email: 'a@b.com',
      name: 'A',
      commits: 1,
      insertions: null,
      deletions: null,
      firstAt: 1,
      lastAt: 2,
    });
    expect(parsed.insertions).toBeNull();
  });

  it('covers the stats channel with a schema', () => {
    const channelKeys = [...Object.keys(CHANNELS), ...Object.keys(EVENT_CHANNELS)].filter((key) =>
      key.startsWith('stats'),
    );
    expect(channelKeys).toEqual(['statsSummary']);
    expect(schemas).toHaveProperty('StatsSummaryRequest');
    expect(schemas).toHaveProperty('StatsSummaryResponse');
  });
});

describe('keybindings', () => {
  it('binds every command at most once', () => {
    const commands = DEFAULT_KEYMAP.map((b) => b.command);
    expect(new Set(commands).size).toBe(commands.length);
  });

  it('binds every chord at most once per namespace, except the browser.*/terminal.* carve-outs', () => {
    // Phase 32 Theme C: the browser's own tab chords (Mod+w, Mod+1…Mod+9)
    // intentionally reuse chords repo.close/graph.focus/status.focus already
    // own. A later theme added terminal.new/terminal.close onto Mod+t/Mod+w
    // too, so Mod+w is now a genuine three-way chord (browser.closeTab /
    // terminal.close / repo.close) — `use-keybindings.ts` resolves it by
    // preferring browser.* while the pane is open, then terminal.* while a
    // session exists to act on, then the app-wide fallback. At most one
    // command per namespace (browser./terminal./neither) may claim a given
    // chord; any OTHER duplicate is a real mistake this test still catches.
    const byChord = new Map<string, string[]>();
    for (const binding of DEFAULT_KEYMAP) {
      byChord.set(binding.chord, [...(byChord.get(binding.chord) ?? []), binding.command]);
    }
    for (const [chord, commands] of byChord) {
      if (commands.length === 1) continue;
      const browserCommands = commands.filter((c) => c.startsWith('browser.'));
      const terminalCommands = commands.filter((c) => c.startsWith('terminal.'));
      const rest = commands.filter((c) => !c.startsWith('browser.') && !c.startsWith('terminal.'));
      expect(browserCommands, `chord ${chord} bound to ${commands.join(', ')}`).toHaveLength(1);
      expect(terminalCommands.length, `chord ${chord} bound to ${commands.join(', ')}`).toBeLessThanOrEqual(1);
      expect(rest.length, `chord ${chord} bound to ${commands.join(', ')}`).toBeLessThanOrEqual(1);
      expect(commands, `chord ${chord} bound to ${commands.join(', ')}`).toHaveLength(
        browserCommands.length + terminalCommands.length + rest.length,
      );
    }
  });

  it('only binds known command ids', () => {
    for (const binding of DEFAULT_KEYMAP) expect(isCommandId(binding.command)).toBe(true);
  });

  it('toggles the terminal with Ctrl+` on every platform', () => {
    // macOS reserves Cmd+` for cycling windows within an app — taking it would
    // break a system gesture, so this must stay Ctrl even on darwin.
    const toggle = DEFAULT_KEYMAP.find((b) => b.command === 'terminal.toggle');
    expect(toggle?.chord).toBe('Ctrl+`');
    expect(toggle?.chord.startsWith('Mod')).toBe(false);
  });

  it('gives the reload pair the browser chords with global scope so they escape the terminal', () => {
    // Mod+R / Mod+Shift+R mean reload everywhere, including when the terminal
    // is focused. Both carry `scope: 'global'` so they are in GLOBAL_CHORDS
    // and escape xterm.
    const soft = DEFAULT_KEYMAP.find((b) => b.command === 'app.reload');
    const hard = DEFAULT_KEYMAP.find((b) => b.command === 'app.hardReload');
    expect(soft?.chord).toBe('Mod+r');
    expect(hard?.chord).toBe('Mod+Shift+r');
    expect(soft?.scope).toBe('global');
    expect(hard?.scope).toBe('global');
    expect(GLOBAL_CHORDS).toContain('Mod+r');
    expect(GLOBAL_CHORDS).toContain('Mod+Shift+r');
  });

  it('yields exactly the panel-history pair, the loop toggle, detach-active and browser find to the shell, and nothing else', () => {
    // Five wide on purpose: `app` scope does not, on its own, keep a chord out
    // of the terminal, and everything else is better off firing from there.
    // `panel.back`/`panel.forward` (Phase 42 Theme D) yield to the shell
    // because `Mod+[` off macOS is `Ctrl+[`, which is `ESC` in every shell —
    // `fab.toggle` joins them off the back of taking `Mod+l`, which is
    // `Ctrl+L`, i.e. clear-screen — and `window.detachActive` (Phase 55) joins
    // them for the same reason: `Mod+Shift+D` off macOS is `Ctrl+Shift+D`,
    // meaningful inside a shell. `browser.find` (Phase 32 Theme G) joins them
    // because `Mod+f` off macOS is `Ctrl+F`, readline's forward-char.
    expect([...TERMINAL_YIELD_COMMANDS].sort()).toEqual([
      'browser.find',
      'fab.toggle',
      'panel.back',
      'panel.forward',
      'window.detachActive',
    ]);
    for (const command of TERMINAL_YIELD_COMMANDS) expect(isCommandId(command)).toBe(true);
  });

  it('gives Monaco its OWN yield set (Phase 64 Theme D) — not a superset of the terminal\'s', () => {
    const monacoRoot = YIELD_ROOTS.find((root) => root.selector === '.monaco-editor');
    expect(monacoRoot).toBeDefined();
    expect([...monacoRoot!.commands].sort()).toEqual([
      'browser.find',
      'panel.back',
      'panel.forward',
      'status.commit',
    ]);
    for (const command of monacoRoot!.commands) expect(isCommandId(command)).toBe(true);
    // `fab.toggle`/`window.detachActive` are the terminal's carve-out, not
    // Monaco's — bolting `.monaco-editor` onto `insideTerminal` would have
    // made Monaco swallow them too.
    expect(monacoRoot!.commands).not.toContain('fab.toggle');
    expect(monacoRoot!.commands).not.toContain('window.detachActive');
  });

  it('gives the loop panel Mod+l and the lock screen its shifted sibling', () => {
    // "L" for Loops — the panel's own name, not a letter left over once g and
    // b were taken. The lock screen takes the same letter one modifier up, so
    // the two "L" surfaces read as a family; neither is `global`, since the
    // xterm escape allow-list is not where either belongs.
    const fab = DEFAULT_KEYMAP.find((b) => b.command === 'fab.toggle');
    const lock = DEFAULT_KEYMAP.find((b) => b.command === 'app.lock');
    expect(fab?.chord).toBe('Mod+l');
    expect(lock?.chord).toBe('Mod+Shift+l');
    expect(fab?.scope).toBe('app');
    expect(lock?.scope).toBe('app');
    expect(GLOBAL_CHORDS).not.toContain('Mod+l');
    expect(GLOBAL_CHORDS).not.toContain('Mod+Shift+l');
    // Mod+m and Mod+Alt+l are what these two used to be; nothing may quietly
    // inherit either, or an old muscle memory starts firing a new command.
    expect(DEFAULT_KEYMAP.map((b) => b.chord)).not.toContain('Mod+m');
    expect(DEFAULT_KEYMAP.map((b) => b.chord)).not.toContain('Mod+Alt+l');
  });

  it('leaves view.refresh and sync.fetch declared but unbound, the reload pair having taken their chords', () => {
    expect(DEFAULT_KEYMAP.find((b) => b.command === 'view.refresh')).toBeUndefined();
    expect(DEFAULT_KEYMAP.find((b) => b.command === 'sync.fetch')).toBeUndefined();
    // Still first-class commands, so the palette and the native menu list them.
    expect(COMMAND_IDS).toContain('view.refresh');
    expect(COMMAND_IDS).toContain('sync.fetch');
  });

  it('lets the terminal toggle escape xterm', () => {
    // Scope `global` is what puts a chord on the allow-list that bypasses the
    // terminal's key handling; without it the toggle dies inside the shell.
    expect(GLOBAL_CHORDS).toContain('Ctrl+`');
  });

  it('rejects an unknown command id', () => {
    expect(isCommandId('nope.nope')).toBe(false);
    expect(COMMAND_IDS.length).toBeGreaterThan(0);
  });
});


describe('LogStartRequest.revisions', () => {
  it('defaults to every ref, so a pre-filter payload still parses', () => {
    const parsed = schemas.LogStartRequest.parse({ repoId: 'r1', requestId: 'r1#1' });
    expect(parsed.revisions).toEqual([]);
    expect(parsed.limit).toBe(50_000);
  });

  it('carries fully-qualified refs through unchanged', () => {
    // Fully-qualified because `main` and `origin/main` are different commits
    // with the same short name, and `git log main` would resolve one silently.
    const parsed = schemas.LogStartRequest.parse({
      repoId: 'r1',
      requestId: 'r1#2',
      revisions: ['refs/heads/main', 'refs/remotes/origin/main'],
    });
    expect(parsed.revisions).toEqual(['refs/heads/main', 'refs/remotes/origin/main']);
  });
});

/**
 * The `pty:*` and `terminal:*` payloads, swept as a table.
 *
 * A table rather than a describe-block each so that adding a channel without a
 * schema test shows up as a missing row instead of as silence — the coverage
 * assertion at the end of this block is what turns that from a convention into
 * a failure. There were no pty schema tests at all before this, which is how
 * `PtyCreateRequest` grew four fields across Phase 15 without one.
 */
describe('terminal and pty schemas', () => {
  const session = {
    id: 's1',
    kind: 'shell' as const,
    title: 'midnite-studio',
    cwd: '/repo',
    repoId: 'r1',
    createdAt: 0,
  };

  const ptyCreate = {
    sessionId: 's1',
    kind: 'shell' as const,
    repoId: 'r1',
    cwd: '/repo',
    cols: 80,
    rows: 24,
  };

  const OUTPUT_SESSION = {
    id: 'output-01234567-89ab-cdef-0123-456789abcdef',
    kind: 'shell' as const,
    title: 'Guardian',
    cwd: '/repo',
    repoId: 'r1',
    createdAt: 1,
    surface: 'output' as const,
  };

  /**
   * Each row: the schema, one payload that must parse, and payloads that must
   * not — each paired with what it is actually testing, so a failure names the
   * rule rather than an index.
   */
  const CASES: {
    name: string;
    schema: { parse: (value: unknown) => unknown };
    valid: unknown;
    invalid: [string, unknown][];
  }[] = [
    {
      name: 'PtyCreateRequest',
      schema: schemas.PtyCreateRequest,
      valid: ptyCreate,
      invalid: [
        // The session record exists before the process does; a pty with no
        // session to append its output to has nowhere to write scrollback.
        ['no sessionId', { ...ptyCreate, sessionId: undefined }],
        ['empty sessionId', { ...ptyCreate, sessionId: '' }],
        ['unknown kind', { ...ptyCreate, kind: 'wizard' }],
        // Zero or fractional dimensions reach node-pty, which is a native
        // module — a bad size there is not a validation error, it is a crash.
        ['zero cols', { ...ptyCreate, cols: 0 }],
        ['fractional rows', { ...ptyCreate, rows: 24.5 }],
        ['negative rows', { ...ptyCreate, rows: -1 }],
      ],
    },
    {
      name: 'PtyCreateResponse',
      schema: schemas.PtyCreateResponse,
      valid: { ok: true, ptyId: 'p1' },
      invalid: [
        // The discriminant is the whole contract: node-pty is loaded lazily and
        // fails soft, so a bare `{ptyId}` would read as neither arm.
        ['no discriminant', { ptyId: 'p1' }],
        ['failure without a message', { ok: false }],
        ['success without a ptyId', { ok: true }],
      ],
    },
    {
      name: 'PtyInputRequest',
      schema: schemas.PtyInputRequest,
      valid: { ptyId: 'p1', data: 'ls\r' },
      invalid: [['no data', { ptyId: 'p1' }]],
    },
    {
      name: 'PtyResizeRequest',
      schema: schemas.PtyResizeRequest,
      valid: { ptyId: 'p1', cols: 120, rows: 40 },
      invalid: [
        ['zero cols', { ptyId: 'p1', cols: 0, rows: 40 }],
        ['fractional cols', { ptyId: 'p1', cols: 120.5, rows: 40 }],
      ],
    },
    {
      name: 'PtyKillRequest',
      schema: schemas.PtyKillRequest,
      valid: { ptyId: 'p1' },
      invalid: [['no ptyId', {}]],
    },
    {
      name: 'PtySnapshotRequest',
      schema: schemas.PtySnapshotRequest,
      valid: { ptyId: 'p1' },
      invalid: [['no ptyId', {}], ['empty ptyId', { ptyId: '' }]],
    },
    {
      name: 'PtySnapshotResponse',
      schema: schemas.PtySnapshotResponse,
      valid: { bytes: new Uint8Array(2), cols: 120, rows: 40 },
      invalid: [
        ['zero cols', { bytes: new Uint8Array(0), cols: 0, rows: 40 }],
        ['fractional cols', { bytes: new Uint8Array(0), cols: 120.5, rows: 40 }],
      ],
    },
    {
      name: 'PtySubscribeRequest',
      schema: schemas.PtySubscribeRequest,
      valid: { ptyId: 'p1' },
      invalid: [['no ptyId', {}], ['empty ptyId', { ptyId: '' }]],
    },
    {
      name: 'PtyUnsubscribeRequest',
      schema: schemas.PtyUnsubscribeRequest,
      valid: { ptyId: 'p1' },
      invalid: [['no ptyId', {}], ['empty ptyId', { ptyId: '' }]],
    },
    {
      name: 'PtyExitEvent',
      schema: schemas.PtyExitEvent,
      valid: { ptyId: 'p1', exitCode: 0 },
      invalid: [
        ['no exitCode', { ptyId: 'p1' }],
        ['fractional exitCode', { ptyId: 'p1', exitCode: 1.5 }],
      ],
    },
    {
      name: 'PtyAgentChangedEvent',
      schema: schemas.PtyAgentChangedEvent,
      valid: { ptyId: 'p1', agentId: 'codex' },
      invalid: [
        ['no agentId at all', { ptyId: 'p1' }],
        // `null` is a real answer — "looked, recognised nothing" — but an empty
        // string is not one, and would resolve to no roster entry either way.
        ['an empty agentId', { ptyId: 'p1', agentId: '' }],
        ['no ptyId', { agentId: null }],
      ],
    },
    {
      name: 'PtyCommandChangedEvent',
      schema: schemas.PtyCommandChangedEvent,
      valid: { ptyId: 'p1', command: 'pnpm dev' },
      invalid: [
        ['no command at all', { ptyId: 'p1' }],
        // An empty string is not "back at the prompt" — that is `null`.
        ['an empty command', { ptyId: 'p1', command: '' }],
        ['no ptyId', { command: null }],
      ],
    },
    {
      name: 'PtyActivityEvent',
      schema: schemas.PtyActivityEvent,
      valid: { ptyId: 'p1', activity: 'thinking' },
      invalid: [
        ['an unrecognised activity value', { ptyId: 'p1', activity: 'busy' }],
        ['no ptyId', { activity: null }],
      ],
    },
    {
      name: 'TerminalListResponse',
      schema: schemas.TerminalListResponse,
      valid: {
        sessions: [
          { session, scrollback: new Uint8Array([0x24, 0x20]), live: null },
          {
            session,
            scrollback: new Uint8Array(),
            live: { ptyId: 'p1', pid: 123, cols: 80, rows: 24 },
            legacy: true,
          },
        ],
        broker: { mode: 'broker' },
      },
      invalid: [
        // Scrollback crosses as raw pty bytes via structured clone, never as a
        // string — decoding it anywhere but xterm mangles escape sequences.
        ['scrollback as a string', { sessions: [{ session, scrollback: '$ ', live: null }] }],
        ['scrollback as a number array', { sessions: [{ session, scrollback: [36, 32], live: null }] }],
        ['session missing its cwd', { sessions: [{ session: { ...session, cwd: undefined }, scrollback: new Uint8Array(), live: null }] }],
        ['no live key at all', { sessions: [{ session, scrollback: new Uint8Array() }] }],
        ['live.pid zero', { sessions: [{ session, scrollback: new Uint8Array(), live: { ptyId: 'p1', pid: 0, cols: 80, rows: 24 } }] }],
        ['unknown broker mode', { sessions: [], broker: { mode: 'detached' } }],
      ],
    },
    {
      name: 'TerminalSaveRequest',
      schema: schemas.TerminalSaveRequest,
      valid: { session },
      // The agent case is a POSITIVE one and lives in its own test below.
      invalid: [
        ['no session', {}],
        // `kind` and `agentId` are one fact; either half alone degrades silently.
        ['an agent session with no agentId to start it', { session: { ...session, kind: 'agent' } }],
        ['a shell session carrying an agentId', { session: { ...session, agentId: 'claude' } }],
      ],
    },
    {
      name: 'TerminalForgetRequest',
      schema: schemas.TerminalForgetRequest,
      valid: { sessionId: 's1' },
      invalid: [['empty sessionId', { sessionId: '' }]],
    },
    {
      name: 'TerminalReorderRequest',
      schema: schemas.TerminalReorderRequest,
      valid: { sessionIds: ['s1', 's2'] },
      invalid: [
        // The whole order, not a moved-from/moved-to pair — but an empty id in
        // it would silently drop a session on replay.
        ['an empty id in the list', { sessionIds: ['s1', ''] }],
        ['ids as numbers', { sessionIds: [1, 2] }],
      ],
    },
    {
      name: 'TerminalRecoverDetachedResponse',
      schema: schemas.TerminalRecoverDetachedResponse,
      valid: {
        ok: true,
        recovered: [{ sessionId: 's1', title: 'bilo', cwd: '/Users/x/bilo', repoId: 'repo:/Users/x/bilo', legacy: true }],
        live: 3,
        previousBuild: 1,
      },
      invalid: [
        ['a recovered row with no cwd', { ok: true, recovered: [{ sessionId: 's1', title: '', cwd: '', repoId: 'r', legacy: true }], live: 1, previousBuild: 1 }],
        ['a negative count', { ok: true, recovered: [], live: -1, previousBuild: 0 }],
        ['an error without its message', { ok: false, kind: 'error' }],
      ],
    },
    {
      name: 'TerminalEndSessionsRequest',
      schema: schemas.TerminalEndSessionsRequest,
      valid: { sessionIds: ['s1'] },
      invalid: [
        // Nothing to end is a caller bug, not a no-op to answer.
        ['no ids', { sessionIds: [] }],
        ['an empty id', { sessionIds: [''] }],
      ],
    },
    {
      name: 'TerminalEndSessionsResponse',
      schema: schemas.TerminalEndSessionsResponse,
      valid: { ok: true, ended: ['s1', 's2'] },
      invalid: [['ended as a count', { ok: true, ended: 2 }]],
    },
    {
      name: 'TerminalOutputRequest',
      schema: schemas.TerminalOutputRequest,
      valid: { sessionId: 'output-01234567-89ab-cdef-0123-456789abcdef' },
      invalid: [
        ['a pty id', { sessionId: 'pty-1' }],
        ['a saved session id', { sessionId: '01234567-89ab-cdef-0123-456789abcdef' }],
        ['a path tacked on', { sessionId: 'output-01234567-89ab-cdef-0123-456789abcdef/../x' }],
      ],
    },
    {
      name: 'TerminalOutputListResponse',
      schema: schemas.TerminalOutputListResponse,
      valid: { outputs: [{ session: OUTPUT_SESSION, ended: null }] },
      invalid: [['an entry with no end state', { outputs: [{ session: OUTPUT_SESSION }] }]],
    },
    {
      name: 'TerminalOutputSnapshotResponse',
      schema: schemas.TerminalOutputSnapshotResponse,
      valid: { text: 'a', end: 1 },
      invalid: [['a negative offset', { text: 'a', end: -1 }]],
    },
    {
      name: 'TerminalOutputOpenedEvent',
      schema: schemas.TerminalOutputOpenedEvent,
      valid: { session: OUTPUT_SESSION },
      invalid: [['no session', {}]],
    },
    {
      name: 'TerminalOutputDataEvent',
      schema: schemas.TerminalOutputDataEvent,
      valid: { sessionId: OUTPUT_SESSION.id, offset: 0, text: 'a' },
      invalid: [['another kind of id', { sessionId: 's1', offset: 0, text: 'a' }]],
    },
    {
      name: 'TerminalOutputEndedEvent',
      schema: schemas.TerminalOutputEndedEvent,
      valid: { sessionId: OUTPUT_SESSION.id, ok: true },
      invalid: [['no verdict', { sessionId: OUTPUT_SESSION.id }]],
    },
    {
      name: 'NotesListResponse',
      schema: schemas.NotesListResponse,
      valid: {
        notes: [
          {
            id: 'n1',
            repoId: 'r1',
            body: 'Note body',
            status: 'captured',
            done: false,
            createdAt: 100,
            updatedAt: 100,
            order: 0,
          },
        ],
      },
      invalid: [
        [
          'invalid status',
          {
            notes: [
              {
                id: 'n1',
                repoId: 'r1',
                body: 'b',
                status: 'unknown',
                done: false,
                createdAt: 1,
                updatedAt: 1,
                order: 0,
              },
            ],
          },
        ],
      ],
    },
    {
      name: 'NotesSaveRequest',
      schema: schemas.NotesSaveRequest,
      valid: {
        note: {
          id: 'n1',
          repoId: 'r1',
          body: 'Note body',
          status: 'captured',
          done: false,
          createdAt: 100,
          updatedAt: 100,
          order: 0,
        },
      },
      invalid: [
        [
          'empty note id',
          {
            note: {
              id: '',
              repoId: 'r1',
              body: 'b',
              status: 'captured',
              done: false,
              createdAt: 1,
              updatedAt: 1,
              order: 0,
            },
          },
        ],
      ],
    },
    {
      name: 'NotesDeleteRequest',
      schema: schemas.NotesDeleteRequest,
      valid: { id: 'n1', repoId: 'r1' },
      invalid: [['empty note id', { id: '' }]],
    },
    {
      name: 'NotesReorderRequest',
      schema: schemas.NotesReorderRequest,
      valid: { repoId: 'r1', noteIds: ['n1', 'n2'] },
      invalid: [['empty note id in list', { repoId: 'r1', noteIds: ['n1', ''] }]],
    },
    {
      name: 'NotesReviewGradeRequest',
      schema: schemas.NotesReviewGradeRequest,
      valid: { repoId: 'r1', cardId: 'n1#ab', grade: 'good' },
      invalid: [
        ['an unknown grade', { repoId: 'r1', cardId: 'c', grade: 'perfect' }],
        ['an empty card id', { repoId: 'r1', cardId: '', grade: 'good' }],
      ],
    },
    {
      name: 'NotesReviewGradeResponse',
      schema: schemas.NotesReviewGradeResponse,
      valid: { ok: true, nextDue: 5 },
      invalid: [['ok without a due date', { ok: true }]],
    },
    {
      name: 'NotesCaptureRequest',
      schema: schemas.NotesCaptureRequest,
      valid: { body: 'a thought' },
      invalid: [['an empty body', { body: '' }]],
    },
    {
      name: 'NotesCaptureResponse',
      schema: schemas.NotesCaptureResponse,
      valid: { ok: true, target: 'inbox', noteId: 'n1' },
      invalid: [['a target that is a path', { ok: true, target: '/tmp/x' }]],
    },
  ];

  for (const { name, schema, valid, invalid } of CASES) {
    describe(name, () => {
      it('parses a well-formed payload', () => {
        expect(() => schema.parse(valid)).not.toThrow();
      });

      for (const [why, payload] of invalid) {
        it(`rejects ${why}`, () => {
          expect(() => schema.parse(payload)).toThrow();
        });
      }
    });
  }

  it('carries an agent session through save unchanged', () => {
    // `agent` differs from `shell` only by what was typed into it on startup,
    // so the record has to round-trip `agentId` rather than normalise it away.
    const agent = { ...session, kind: 'agent' as const, agentId: 'claude' };
    expect(schemas.TerminalSaveRequest.parse({ session: agent })).toMatchObject({
      session: { kind: 'agent', agentId: 'claude' },
    });
  });

  /**
   * `null` is not an absence, and the wire has to carry it as one of two real
   * answers.
   *
   * The renderer keys this into a `Record<string, string | null>` where a
   * *missing key* means "never probed" and `null` means "probed, nothing
   * running" — the first has to leave an agent session wearing its mark and the
   * second has to take it away. A schema that dropped `null` to `undefined`
   * would collapse the two and every agent row would keep its mark forever.
   */
  it('carries a null agent as a real answer, not an absence', () => {
    const parsed = schemas.PtyAgentChangedEvent.parse({ ptyId: 'p1', agentId: null });

    expect(parsed.agentId).toBeNull();
    expect('agentId' in parsed).toBe(true);
  });

  /**
   * `null` is the wire's explicit "the detector has nothing to say" — no
   * marker set for the running agent, or one disabled after tripping its time
   * budget — which the renderer draws as the quiet "unknown" mark.
   */
  it('carries a null activity as a real answer, not an absence', () => {
    const parsed = schemas.PtyActivityEvent.parse({ ptyId: 'p1', activity: null });

    expect(parsed.activity).toBeNull();
    expect('activity' in parsed).toBe(true);
  });

  it('defaults an agent pty to no initial input', () => {
    // `initialInput` is what makes an agent session an agent session; it must
    // stay absent rather than becoming '' when nobody sets it.
    expect(schemas.PtyCreateRequest.parse(ptyCreate).initialInput).toBeUndefined();
    expect(
      schemas.PtyCreateRequest.parse({ ...ptyCreate, kind: 'agent', agentId: 'claude', initialInput: 'claude\r' })
        .initialInput,
    ).toBe('claude\r');
  });

  /**
   * Per-session env (Phase 96 Theme H) — `ollamaLaunchRecipe`'s
   * `ANTHROPIC_API_KEY: ''` depends on an empty string surviving a zod
   * parse unchanged, since `.optional()` on the whole field (not a
   * per-value default) is what would otherwise be tempted to drop it.
   */
  it('defaults to no env override, and keeps an empty string when one is set', () => {
    expect(schemas.PtyCreateRequest.parse(ptyCreate).env).toBeUndefined();

    const withEnv = schemas.PtyCreateRequest.parse({
      ...ptyCreate,
      env: { ANTHROPIC_API_KEY: '', ANTHROPIC_BASE_URL: 'http://127.0.0.1:11434' },
    });
    expect(withEnv.env).toEqual({
      ANTHROPIC_API_KEY: '',
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:11434',
    });
    expect('ANTHROPIC_API_KEY' in (withEnv.env ?? {})).toBe(true);
  });

  it('rejects an env key that is not shouty-snake-case', () => {
    expect(
      schemas.PtyCreateRequest.safeParse({ ...ptyCreate, env: { 'not-an-env-key': 'x' } }).success,
    ).toBe(false);
    expect(
      schemas.PtyCreateRequest.safeParse({ ...ptyCreate, env: { lowercase: 'x' } }).success,
    ).toBe(false);
  });

  /**
   * The one channel in this family that crosses without a zod schema.
   *
   * `pty:data` is a firehose — one message per chunk of shell output, which for
   * anything scrolling is hundreds a second — carrying `{ptyId, data:
   * Uint8Array}` typed on the bridge alone. Parsing every chunk would put zod on
   * the path of each keystroke's echo to buy approximately nothing: the payload
   * is raw bytes whose only consumer is xterm, and its shape is fixed by the
   * emitter in main rather than supplied by a renderer.
   *
   * Listed rather than skipped, so the guard below still fires for the NEXT
   * channel added without validation and this stays a decision on the record
   * instead of an omission nobody notices.
   */
  const UNVALIDATED_BY_DESIGN = ['ptyData'];

  it('PtySnapshotResponse still parses bytes alone', () => {
    expect(schemas.PtySnapshotResponse.safeParse({ bytes: new Uint8Array(1) }).success).toBe(true);
  });

  /**
   * The reason this block is a table.
   *
   * Every `pty:*` and `terminal:*` channel must appear above by name. A new
   * channel added without a row fails here, rather than shipping unvalidated.
   */
  it('covers every pty and terminal channel', () => {
    const covered = new Set(CASES.map((c) => c.name));
    const expected: Record<string, string[]> = {
      ptyCreate: ['PtyCreateRequest', 'PtyCreateResponse'],
      ptyInput: ['PtyInputRequest'],
      ptyResize: ['PtyResizeRequest'],
      ptyKill: ['PtyKillRequest'],
      ptySnapshot: ['PtySnapshotRequest'],
      ptySubscribe: ['PtySubscribeRequest'],
      ptyUnsubscribe: ['PtyUnsubscribeRequest'],
      ptyExit: ['PtyExitEvent'],
      ptyAgentChanged: ['PtyAgentChangedEvent'],
      ptyCommandChanged: ['PtyCommandChangedEvent'],
      ptyActivity: ['PtyActivityEvent'],
      terminalList: ['TerminalListResponse'],
      terminalSave: ['TerminalSaveRequest'],
      terminalForget: ['TerminalForgetRequest'],
      terminalReorder: ['TerminalReorderRequest'],
      terminalRecoverDetached: ['TerminalRecoverDetachedResponse'],
      terminalEndSessions: ['TerminalEndSessionsRequest', 'TerminalEndSessionsResponse'],
      terminalEndPreviousBuild: ['TerminalEndSessionsResponse'],
      terminalOutputList: ['TerminalOutputListResponse'],
      terminalOutputSnapshot: ['TerminalOutputRequest', 'TerminalOutputSnapshotResponse'],
      terminalOutputClose: ['TerminalOutputRequest'],
      terminalOutputOpened: ['TerminalOutputOpenedEvent'],
      terminalOutputData: ['TerminalOutputDataEvent'],
      terminalOutputEnded: ['TerminalOutputEndedEvent'],
    };

    const channelKeys = [...Object.keys(CHANNELS), ...Object.keys(EVENT_CHANNELS)]
      .filter((key) => key.startsWith('pty') || key.startsWith('terminal'))
      .filter((key) => !UNVALIDATED_BY_DESIGN.includes(key));

    expect(channelKeys.sort()).toEqual(Object.keys(expected).sort());
    for (const names of Object.values(expected)) {
      for (const schemaName of names) expect(covered).toContain(schemaName);
    }
  });

  it('keeps the unvalidated list honest', () => {
    // An exemption for a channel that no longer exists is a comment claiming a
    // decision nobody is still making.
    const all = [...Object.keys(CHANNELS), ...Object.keys(EVENT_CHANNELS)];
    for (const key of UNVALIDATED_BY_DESIGN) expect(all).toContain(key);
  });
});

describe('search and blame channels and schemas', () => {
  it('covers every search and blame channel', () => {
    const expected: Record<string, boolean> = {
      searchStart: true,
      searchCancel: true,
      blameRead: true,
      searchBatch: true,
      searchDone: true,
    };

    const channelKeys = [...Object.keys(CHANNELS), ...Object.keys(EVENT_CHANNELS)].filter(
      (key) => key.startsWith('search') || key.startsWith('blame'),
    );

    expect(channelKeys.sort()).toEqual(Object.keys(expected).sort());
  });

  it('validates SearchStartRequest refines against leading "-" and path escapes', () => {
    // Valid commits request
    expect(
      schemas.SearchStartRequest.parse({
        repoId: 'r1',
        mode: 'commits',
        requestId: 'req-1',
        query: {
          grep: ['refactor'],
          author: ['Alice'],
        },
      }),
    ).toBeDefined();

    // Invalid flag starting with '-'
    expect(() =>
      schemas.SearchStartRequest.parse({
        repoId: 'r1',
        mode: 'commits',
        requestId: 'req-1',
        query: {
          grep: ['--bad-flag'],
        },
      }),
    ).toThrow();

    // Invalid path containing '..'
    expect(() =>
      schemas.SearchStartRequest.parse({
        repoId: 'r1',
        mode: 'content',
        requestId: 'req-1',
        query: {
          pattern: 'foo',
          paths: ['../outside'],
        },
      }),
    ).toThrow();
  });
});


describe('workflow contract', () => {
  /*
    The exhaustiveness guards in this file are prefix-scoped and opt-in — there
    is no council block at all, which is exactly why a council channel can be
    added unvalidated. Without this block the only guards a `workflow*` channel
    would get are the two global ones (unique names, `mstudio:` prefix). With
    it, a later channel added without a row here fails the suite.
  */
  it('covers every workflow and demo-api channel', () => {
    const expected: Record<string, string[]> = {
      workflowList: ['WorkflowListResponse'],
      workflowSave: ['WorkflowSaveRequest', 'WorkflowSaveResponse'],
      workflowDelete: ['WorkflowDeleteRequest', 'WorkflowDeleteResponse'],
      workflowRun: ['WorkflowRunRequest', 'WorkflowRunResponse'],
      workflowCancel: ['WorkflowCancelRequest', 'WorkflowCancelResponse'],
      workflowResume: ['WorkflowResumeRequest', 'WorkflowResumeResponse'],
      workflowTemplatesList: ['WorkflowTemplatesListResponse'],
      workflowTemplateSave: ['WorkflowTemplateSaveRequest', 'WorkflowTemplateSaveResponse'],
      workflowTemplateDelete: ['WorkflowTemplateDeleteRequest', 'WorkflowTemplateDeleteResponse'],
      workflowGateDecide: ['WorkflowGateDecideRequest', 'WorkflowGateDecideResponse'],
      workflowRunsList: ['WorkflowRunsListRequest', 'WorkflowRunsListResponse'],
      workflowRunsGet: ['WorkflowRunsGetRequest', 'WorkflowRunsGetResponse'],
      workflowRunChanged: [],
      workflowNodeSessionStarted: ['WorkflowNodeSessionStartedEvent'],
      workflowSetDefaults: ['WorkflowSetDefaultsRequest'],
      demoApiStart: ['DemoApiStartResponse'],
      demoApiStop: ['DemoApiStopResponse'],
      demoApiStatus: ['DemoApiStatusResponse'],
    };

    const channelKeys = [...Object.keys(CHANNELS), ...Object.keys(EVENT_CHANNELS)].filter(
      (key) => key.startsWith('workflow') || key.startsWith('demoApi'),
    );

    expect(channelKeys.sort()).toEqual(Object.keys(expected).sort());
    for (const names of Object.values(expected)) {
      for (const name of names) expect(schemas).toHaveProperty(name);
    }
  });

  it('scopes only a run to a repository — workflows themselves are global, like councils', () => {
    expect(schemas.WorkflowRunRequest.safeParse({ workflowId: 'w1' }).success).toBe(true);
    expect(Object.keys(schemas.WorkflowRunRequest.shape)).toContain('repoId');
    for (const schema of [
      schemas.WorkflowSaveRequest,
      schemas.WorkflowDeleteRequest,
      schemas.WorkflowCancelRequest,
      schemas.WorkflowGateDecideRequest,
      schemas.WorkflowRunsListRequest,
      schemas.WorkflowRunsGetRequest,
    ]) {
      expect(Object.keys(schema.shape)).not.toContain('repoId');
    }
  });

  it('answers a run with the freshly-minted run, not a finished result', () => {
    const parsed = schemas.WorkflowRunResponse.parse({
      ok: true,
      value: {
        id: 'r1',
        workflowId: 'w1',
        workflowName: 'Two steps',
        status: 'running',
        nodes: [{ nodeId: 'a', kind: 'http', label: 'Fetch', status: 'pending', truncated: false }],
        edges: [],
        startedAt: 1,
      },
    });
    expect(parsed.ok && parsed.value.status).toBe('running');
  });

  it('carries the demo API port only on the running arm, and never accepts a chosen one', () => {
    expect(schemas.DemoApiStatusResponse.parse({ running: false })).toEqual({ running: false });
    expect(schemas.DemoApiStatusResponse.parse({ running: true, port: 51234 })).toEqual({
      running: true,
      port: 51234,
    });
    // No start request schema exists at all: the port is main's to choose.
    expect(schemas).not.toHaveProperty('DemoApiStartRequest');
  });

  it('does not blur into the GitHub Actions sense of "workflow"', () => {
    // `forgeWorkflows` is the Actions one and lives under the `forge` prefix;
    // nothing named `workflow*` may answer with a Forge shape.
    expect(Object.keys(CHANNELS)).toContain('forgeWorkflows');
    expect(CHANNELS.workflowList).not.toBe(CHANNELS.forgeWorkflows);
  });
});

describe('media contract (Phase 99 Theme A)', () => {
  it('covers every media channel', () => {
    const expected: Record<string, string[]> = {
      mediaProjectList: ['MediaProjectListRequest', 'MediaProjectListResponse'],
      mediaProjectCreate: ['MediaProjectCreateRequest', 'MediaProjectCreateResponse'],
      mediaProjectRename: ['MediaProjectRenameRequest', 'MediaProjectRenameResponse'],
      mediaProjectRemove: ['MediaProjectRemoveRequest', 'MediaProjectRemoveResponse'],
      mediaFileList: ['MediaFileListRequest', 'MediaFileListResponse'],
      mediaFileRead: ['MediaFileReadRequest', 'MediaFileReadResponse'],
      mediaFileWrite: ['MediaFileWriteRequest', 'MediaFileWriteResponse'],
      mediaFileRename: ['MediaFileRenameRequest', 'MediaFileRenameResponse'],
      mediaFileRemove: ['MediaFileRemoveRequest', 'MediaFileRemoveResponse'],
      mediaReveal: ['MediaRevealRequest', 'MediaRevealResponse'],
      mediaImageProviders: ['MediaImageProvidersResponse'],
      mediaImageGenerate: ['MediaImageGenerateRequest', 'MediaImageGenerateResponse'],
      mediaImageCancel: ['MediaImageCancelRequest', 'MediaImageCancelResponse'],
      mediaImageProgress: ['MediaImageProgressPayload'],
      mediaAudioProviders: ['MediaAudioProvidersResponse'],
      mediaAudioImport: ['MediaAudioImportRequest', 'MediaAudioImportResponse'],
      mediaAudioProgress: ['MediaAudioProgressPayload'],
      mediaAudioGenerate: ['MediaAudioGenerateRequest', 'MediaAudioGenerateResponse'],
      mediaAudioCancel: ['MediaAudioCancelRequest', 'MediaAudioCancelResponse'],
      mediaAudioEngine: ['MediaAudioEngineResponse'],
      mediaAudioEngineInstall: ['MediaAudioEngineInstallResponse'],
      mediaAudioEngineProgress: ['MediaAudioEngineProgressPayload'],
      mediaSfx: ['MediaSfxRequest', 'MediaSfxResponse'],
      mediaSfxProgress: ['MediaSfxProgressPayload'],
      mediaAnimation: ['MediaAnimationRequest', 'MediaAnimationResponse'],
      mediaAnimationChanged: ['MediaAnimationChangedPayload'],
      mediaAnimationProgress: ['MediaAnimationProgressPayload'],
      mediaAudioExpand: ['MediaAudioExpandRequest', 'MediaAudioExpandResponse'],
      mediaGmStatus: ['MediaGmStatusResponse'],
      mediaGmEnsure: ['MediaGmEnsureRequest', 'MediaGmEnsureResponse'],
      mediaGmLoad: ['MediaGmLoadRequest', 'MediaGmLoadResponse'],
      mediaGmProgress: ['MediaGmProgressPayload'],
      mediaMusicList: ['MediaMusicListRequest', 'MediaMusicListResponse'],
      mediaMusicRead: ['MediaMusicReadRequest', 'MediaMusicReadResponse'],
      mediaMusicWrite: ['MediaMusicWriteRequest', 'MediaMusicWriteResponse'],
      mediaMusicImport: ['MediaMusicImportRequest', 'MediaMusicImportResponse'],
      mediaMusicDelete: ['MediaMusicDeleteRequest', 'MediaMusicDeleteResponse'],
      mediaMusicExport: ['MediaMusicExportRequest', 'MediaMusicExportResponse'],
      mediaMusicSendToGenerator: ['MediaMusicSendToGeneratorRequest', 'MediaMusicSendToGeneratorResponse'],
      mediaMusicAgentRun: ['MediaMusicAgentRunRequest', 'MediaMusicAgentRunResponse'],
      mediaMusicAgentCancel: ['MediaMusicAgentCancelRequest', 'MediaMusicAgentCancelResponse'],
      mediaMusicAgy: ['MediaMusicAgyRequest', 'MediaMusicAgyResponse'],
      mediaMusicChat: ['MediaMusicChatRequest', 'MediaMusicChatResponse'],
      mediaMusicChanged: ['MediaMusicChangedPayload'],
      mediaMusicOpen: ['MediaMusicOpenPayload'],
      mediaMusicAgentProgress: ['MediaMusicAgentProgressPayload'],
      mediaModelProviders: ['MediaModelProvidersResponse'],
      mediaModelGenerate: ['MediaModelGenerateRequest', 'MediaModelGenerateResponse'],
      mediaModelCancel: ['MediaModelCancelRequest', 'MediaModelCancelResponse'],
      mediaModelExport: ['MediaModelExportRequest', 'MediaModelExportResponse'],
      mediaModelSaveEdit: ['MediaModelSaveEditRequest', 'MediaModelSaveEditResponse'],
      mediaModelLibrary: ['MediaModelLibraryRequest', 'MediaModelLibraryResponse'],
      mediaModelMesh: ['MediaModelMeshRequest', 'MediaModelMeshResponse'],
      mediaModelProgress: ['MediaModelProgressPayload'],
      mediaModelChanged: ['MediaModelChangedPayload'],
      mediaModelOpen: ['MediaModelOpenPayload'],
      mediaModelSf3d: ['MediaModelSf3dRequest', 'MediaModelSf3dResponse'],
      mediaModelSf3dProgress: ['MediaModelSf3dProgressPayload'],
      mediaTerrainLibrary: ['MediaTerrainLibraryRequest', 'MediaTerrainLibraryResponse'],
      mediaTerrainGet: ['MediaTerrainGetRequest', 'MediaTerrainGetResponse'],
      mediaTerrainSetSpec: ['MediaTerrainSetSpecRequest', 'MediaTerrainSetSpecResponse'],
      mediaTerrainSetInput: ['MediaTerrainSetInputRequest', 'MediaTerrainSetInputResponse'],
      mediaTerrainBuild: ['MediaTerrainBuildRequest', 'MediaTerrainBuildResponse'],
      mediaTerrainCancel: ['MediaTerrainCancelRequest', 'MediaTerrainCancelResponse'],
      mediaTerrainPaint: ['MediaTerrainPaintRequest', 'MediaTerrainPaintResponse'],
      mediaTerrainRoadKey: ['MediaTerrainRoadKeyRequest', 'MediaTerrainRoadKeyResponse'],
      mediaTerrainExport: ['MediaTerrainExportRequest', 'MediaTerrainExportResponse'],
      mediaTerrainProgress: ['MediaTerrainProgressPayload'],
      mediaTerrainChanged: ['MediaTerrainChangedPayload'],
      mediaTerrainOpen: ['MediaTerrainOpenPayload'],
      mediaSpriteLibrary: ['MediaSpriteLibraryRequest', 'MediaSpriteLibraryResponse'],
      mediaSpriteGet: ['MediaSpriteGetRequest', 'MediaSpriteGetResponse'],
      mediaSpriteSetSpec: ['MediaSpriteSetSpecRequest', 'MediaSpriteSetSpecResponse'],
      mediaSpriteSetReference: ['MediaSpriteSetReferenceRequest', 'MediaSpriteSetReferenceResponse'],
      mediaSpriteGenerate: ['MediaSpriteGenerateRequest', 'MediaSpriteGenerateResponse'],
      mediaSpriteCancel: ['MediaSpriteCancelRequest', 'MediaSpriteCancelResponse'],
      mediaSpritePatchFrames: ['MediaSpritePatchFramesRequest', 'MediaSpritePatchFramesResponse'],
      mediaSpriteExport: ['MediaSpriteExportRequest', 'MediaSpriteExportResponse'],
      mediaSpriteImportMap: ['MediaSpriteImportMapRequest', 'MediaSpriteImportMapResponse'],
      mediaSpriteProgress: ['MediaSpriteProgressPayload'],
      mediaSpriteChanged: ['MediaSpriteChangedPayload'],
      mediaSpriteOpen: ['MediaSpriteOpenPayload'],
      mediaSpriteRenderReady: ['MediaSpriteRenderReadyRequest', 'MediaSpriteRenderReadyResponse'],
      mediaSpriteRenderFrames: ['MediaSpriteRenderFramesRequest', 'MediaSpriteRenderFramesResponse'],
      mediaMapGet: ['MediaMapGetRequest', 'MediaMapGetResponse'],
      mediaMapSetView: ['MediaMapSetViewRequest', 'MediaMapSetViewResponse'],
      mediaMapSources: ['MediaMapSourcesResponse'],
      mediaMapCache: ['MediaMapCacheRequest', 'MediaMapCacheResponse'],
      mediaMapCapture: ['MediaMapCaptureRequest', 'MediaMapCaptureResponse'],
      mediaMapCaptureCancel: ['MediaMapCaptureCancelRequest', 'MediaMapCaptureCancelResponse'],
      mediaMapCaptureProgress: ['MediaMapCaptureProgressPayload'],
      mediaMapOpen: ['MediaMapOpenPayload'],
      mediaSpriteRenderRequest: ['MediaSpriteRenderRequestPayload'],
      mediaFfmpegStatus: ['MediaFfmpegStatusResponse'],
      mediaExport: ['MediaExportRequest', 'MediaExportResponse'],
      mediaExportCancel: ['MediaExportCancelRequest', 'MediaExportCancelResponse'],
      mediaDocEdit: ['MediaDocEditRequest', 'MediaDocEditResponse'],
      mediaDocExport: ['MediaDocExportRequest', 'MediaDocExportResponse'],
      mediaChanged: ['MediaChangedPayload'],
      mediaExportProgress: ['MediaExportProgressPayload'],
      // Phase 113 Theme R — Media ▸ Library.
      mediaLibraryRoots: ['MediaLibraryRootsResponse'],
      mediaLibraryAddRoot: ['MediaLibraryAddRootResponse'],
      mediaLibraryRemoveRoot: ['MediaLibraryRemoveRootRequest', 'MediaLibraryRemoveRootResponse'],
      mediaLibraryScan: ['MediaLibraryScanRequest', 'MediaLibraryScanResponse'],
      mediaLibraryItems: ['MediaLibraryItemsRequest', 'MediaLibraryItemsResponse'],
      mediaLibraryProgress: ['MediaLibraryProgressRequest', 'MediaLibraryProgressResponse'],
      mediaLibraryClearProgress: ['MediaLibraryClearProgressRequest', 'MediaLibraryClearProgressResponse'],
      mediaLibrarySettingsGet: ['MediaLibrarySettingsResponse'],
      mediaLibrarySettingsSet: ['MediaLibrarySettingsSetRequest', 'MediaLibrarySettingsSetResponse'],
      mediaLibraryChanged: ['MediaLibraryChangedPayload'],
      mediaLibraryScanProgress: ['MediaLibraryScanProgressPayload'],
      // Phase 113 Theme R slice 2 — playlists and LAN sharing.
      mediaLibraryPlaylists: ['MediaLibraryPlaylistsResponse'],
      mediaLibraryPlaylistCreate: ['MediaLibraryPlaylistCreateRequest', 'MediaLibraryPlaylistCreateResponse'],
      mediaLibraryPlaylistRename: ['MediaLibraryPlaylistRenameRequest', 'MediaLibraryPlaylistRenameResponse'],
      mediaLibraryPlaylistSetItems: ['MediaLibraryPlaylistSetItemsRequest', 'MediaLibraryPlaylistSetItemsResponse'],
      mediaLibraryPlaylistDelete: ['MediaLibraryPlaylistDeleteRequest', 'MediaLibraryPlaylistDeleteResponse'],
      mediaLibraryLanStatus: ['MediaLibraryLanStatusResponse'],
      mediaLibraryLanStart: ['MediaLibraryLanStartRequest', 'MediaLibraryLanStartResponse'],
      mediaLibraryLanStop: ['MediaLibraryLanStopResponse'],
      mediaLibraryLanRegenerate: ['MediaLibraryLanRegenerateResponse'],
      mediaLibraryLanSettingsSet: ['MediaLibraryLanSettingsSetRequest', 'MediaLibraryLanSettingsSetResponse'],
      mediaLibraryLanDetectFfmpeg: ['MediaLibraryLanDetectFfmpegResponse'],
      mediaLibraryLanChooseFfmpeg: ['MediaLibraryLanChooseFfmpegResponse'],
    };
    const channelKeys = [...Object.keys(CHANNELS), ...Object.keys(EVENT_CHANNELS)].filter((key) =>
      key.startsWith('media'),
    );
    expect(channelKeys.sort()).toEqual(Object.keys(expected).sort());
    for (const names of Object.values(expected)) {
      for (const name of names) expect(schemas).toHaveProperty(name);
    }
  });

  it('refuses traversal and absolute paths at the schema', () => {
    const base = { repoId: 'r', tab: 'doc', project: 'p' };
    expect(schemas.MediaFileReadRequest.safeParse({ ...base, path: 'a/b.md' }).success).toBe(true);
    for (const path of ['../x', 'a/../../x', '/etc/passwd', 'a//b']) {
      expect(schemas.MediaFileReadRequest.safeParse({ ...base, path }).success).toBe(false);
    }
    for (const project of ['..', '.hidden', 'a/b']) {
      expect(schemas.MediaProjectCreateRequest.safeParse({ ...base, project }).success).toBe(false);
    }
  });
});

describe('video contract', () => {
  /*
    Same prefix-scoped, opt-in guard as `workflow contract` above — there is
    no council block at all, which is exactly why a council channel can be
    added unvalidated. Without this, a `video*` channel gets only the two
    global guards (unique names, `mstudio:` prefix); with it, a channel added
    with no row here fails the suite (Phase 44 Theme H).
  */
  it('covers every video channel', () => {
    const expected: Record<string, string[]> = {
      videoProjectList: ['VideoProjectListResponse'],
      videoProjectGet: ['VideoProjectGetRequest', 'VideoProjectGetResponse'],
      videoProjectCreate: ['VideoProjectCreateRequest', 'VideoProjectCreateResponse'],
      videoProjectRemove: ['VideoProjectRemoveRequest', 'VideoProjectRemoveResponse'],
      videoStudioStart: ['VideoStudioStartRequest', 'VideoStudioStartResponse'],
      videoStudioStop: ['VideoStudioStopRequest', 'VideoStudioStopResponse'],
      videoStudioStatus: ['VideoStudioStatusRequest', 'VideoStudioStatusResponse'],
      videoRenderStart: ['VideoRenderStartRequest', 'VideoRenderStartResponse'],
      videoRenderCancel: ['VideoRenderCancelRequest', 'VideoRenderCancelResponse'],
      videoRenderList: ['VideoRenderListRequest', 'VideoRenderListResponse'],
      videoToolchain: ['VideoToolchainRequest', 'VideoToolchainResponse'],
      videoProjectFiles: ['VideoProjectFilesRequest', 'VideoProjectFilesResponse'],
      videoProjectReadFile: ['VideoProjectReadFileRequest', 'VideoProjectReadFileResponse'],
      videoFileReveal: ['VideoFileHandoffRequest', 'VideoFileHandoffResponse'],
      videoFileOpen: ['VideoFileHandoffRequest', 'VideoFileHandoffResponse'],
      videoRootGet: ['VideoRootGetResponse'],
      videoRootSet: ['VideoRootSetRequest', 'VideoRootSetResponse'],
      videoRootResolve: ['VideoRootResolveRequest', 'VideoRootResolveResponse'],
      videoSetup: ['VideoSetupRequest', 'VideoSetupResponse'],
      videoEngineGet: ['VideoEngineGetRequest', 'VideoEngineGetResponse'],
      videoEngineSet: ['VideoEngineSetRequest', 'VideoEngineSetResponse'],
      videoStudioChanged: ['VideoStudioChangedPayload'],
      videoRenderProgress: ['VideoRenderProgressPayload'],
    };

    const channelKeys = [...Object.keys(CHANNELS), ...Object.keys(EVENT_CHANNELS)].filter((key) =>
      key.startsWith('video'),
    );

    expect(channelKeys.sort()).toEqual(Object.keys(expected).sort());
    for (const names of Object.values(expected)) {
      for (const name of names) expect(schemas).toHaveProperty(name);
    }
  });

  it('scopes nothing to a repository — video is global, like workflows and councils', () => {
    for (const schema of [
      schemas.VideoProjectGetRequest,
      schemas.VideoProjectCreateRequest,
      schemas.VideoProjectRemoveRequest,
      schemas.VideoStudioStartRequest,
      schemas.VideoRenderStartRequest,
      schemas.VideoToolchainRequest,
    ]) {
      expect(Object.keys(schema.shape)).not.toContain('repoId');
    }
  });
});

describe('database contract (Phase 61)', () => {
  it('covers every db channel with a schema', () => {
    const expected: Record<string, string[]> = {
      dbListConnections: [],
      dbSaveConnection: ['DbSaveConnectionRequest', 'DbSaveConnectionResponse'],
      dbDeleteConnection: ['DbDeleteConnectionRequest', 'DbDeleteConnectionResponse'],
      dbTestConnection: ['DbTestConnectionRequest', 'DbTestConnectionResponse'],
      dbGetSchema: ['DbGetSchemaRequest', 'DbGetSchemaResponse'],
      // Theme H's generated UPDATE — a contract constant ahead of its view.
      dbApplyEdit: [],
      dbQueryStart: ['DbQueryStartRequest'],
      dbQueryCancel: ['DbQueryCancelRequest'],
      dbQueryBatch: ['DbQueryBatchEvent'],
      dbQueryDone: ['DbQueryDoneEvent'],
    };
    const channelKeys = [...Object.keys(CHANNELS), ...Object.keys(EVENT_CHANNELS)].filter((key) =>
      key.startsWith('db'),
    );
    expect(channelKeys.sort()).toEqual(Object.keys(expected).sort());
    for (const names of Object.values(expected)) {
      for (const name of names) expect(schemas).toHaveProperty(name);
    }
  });

  it('never carries a password on the persisted ConnectionConfig shape, only on save/test', () => {
    expect(Object.keys(schemas.DbSaveConnectionRequest.shape)).toEqual(['connection', 'password']);
    expect(Object.keys(schemas.DbSaveConnectionRequest.shape.connection.shape)).not.toContain(
      'password',
    );
  });

  it('resolves query-start immediately — results stream over batch/done, like log.start', () => {
    const parsed = schemas.DbQueryStartRequest.parse({
      connectionId: 'c1',
      requestId: 'c1#1',
      sql: 'SELECT 1',
    });
    expect(parsed).toMatchObject({ connectionId: 'c1', requestId: 'c1#1', sql: 'SELECT 1' });
  });

  it('carries a truncated flag on done, exactly as the log stream does', () => {
    const done = schemas.DbQueryDoneEvent.parse({
      requestId: 'c1#1',
      rowCount: 500,
      truncated: true,
      durationMs: 12,
    });
    expect(done.truncated).toBe(true);
    expect(done.error).toBeUndefined();
  });
});

describe('crash reporting contract (Phase 65)', () => {
  const report = {
    source: 'boundary' as const,
    name: 'TypeError',
    message: 'x is not a function',
    stack: 'TypeError: x\n    at GraphView (graph-view.tsx:1:1)',
    componentStack: '\n    in GraphView',
    view: 'graph',
    role: 'main' as const,
    at: 1_700_000_000_000,
  };

  it('round-trips a full report', () => {
    expect(schemas.ErrorReportSchema.parse(report)).toEqual(report);
  });

  it('round-trips the minimum a non-boundary source can produce', () => {
    // A thrown non-Error has no stack and no component stack, and a report of
    // it is still worth having.
    const minimal = {
      source: 'unhandled-rejection' as const,
      name: 'thrown-string',
      message: 'nope',
      stack: '',
      role: 'popout' as const,
      at: 1,
    };
    expect(schemas.ErrorReportSchema.parse(minimal)).toEqual(minimal);
  });

  it('caps every string, so a misbehaving renderer cannot send an unbounded one', () => {
    // Not tidiness: an unbounded string over IPC from a renderer that is
    // already broken is a second failure mode layered on the first.
    expect(() => schemas.ErrorReportSchema.parse({ ...report, message: 'x'.repeat(1025) })).toThrow();
    expect(() => schemas.ErrorReportSchema.parse({ ...report, stack: 'x'.repeat(8193) })).toThrow();
    expect(() =>
      schemas.ErrorReportSchema.parse({ ...report, componentStack: 'x'.repeat(8193) }),
    ).toThrow();
    expect(() => schemas.ErrorReportSchema.parse({ ...report, name: 'x'.repeat(129) })).toThrow();
    expect(() => schemas.ErrorReportSchema.parse({ ...report, view: 'x'.repeat(65) })).toThrow();
  });

  it('admits exactly three sources', () => {
    expect(schemas.ErrorReportSourceSchema.options).toEqual([
      'boundary',
      'window-error',
      'unhandled-rejection',
    ]);
  });

  it('reveals no path — the channel takes none and the response carries one', () => {
    // `mstudio:report:reveal` deliberately accepts nothing: a file in userData
    // is under no repository, and widening `shellShowItemInFolder`'s repo-root
    // guard to reach it would weaken a check that is correct.
    expect(schemas.ReportLogPathResponse.parse({ path: null })).toEqual({ path: null });
    expect(schemas.ReportBundleResponse.parse({ text: '' })).toEqual({ text: '' });
  });

  it('does not collide with the repo-lint runner, which owns mstudio:diag:*', () => {
    const diag = Object.values(CHANNELS).filter((name) => name.startsWith('mstudio:diag:'));
    expect(diag.sort()).toEqual([
      'mstudio:diag:detect',
      'mstudio:diag:run',
      'mstudio:diag:trust',
      'mstudio:diag:trust-status',
      'mstudio:diag:untrust',
    ]);
    // Five from Phase 65/93, three from the report feature (gh-status, open-url, copy).
    expect(Object.values(CHANNELS).filter((name) => name.startsWith('mstudio:report:'))).toHaveLength(8);
  });
});

describe('app issue submission contract (Phase 93)', () => {
  const request = { title: '[bug] it crashed', body: 'diagnostics here', kind: 'bug' as const };

  it('round-trips a valid request', () => {
    // `app` is filled in: a request from before the report feature files as Studio.
    expect(schemas.AppIssueSubmitRequestSchema.parse(request)).toEqual({ ...request, app: 'midnite-studio' });
  });

  it('admits exactly two kinds', () => {
    expect(schemas.AppIssueSubmitRequestSchema.shape.kind.options).toEqual(['bug', 'feature']);
  });

  it('refuses an empty or missing title', () => {
    expect(() => schemas.AppIssueSubmitRequestSchema.parse({ ...request, title: '' })).toThrow();
    expect(() => schemas.AppIssueSubmitRequestSchema.parse({ ...request, title: '   ' })).toThrow();
  });

  it('caps title and body, so a misbehaving renderer cannot send an unbounded one', () => {
    expect(() =>
      schemas.AppIssueSubmitRequestSchema.parse({ ...request, title: 'x'.repeat(1025) }),
    ).toThrow();
    expect(() =>
      schemas.AppIssueSubmitRequestSchema.parse({ ...request, body: 'x'.repeat(schemas.FORGE_BODY_MAX + 1) }),
    ).toThrow();
  });

  it('extends ForgeWriteResult with a nullable url, defaulting to null', () => {
    expect(
      schemas.AppIssueSubmitResultSchema.parse({
        ok: true,
        cli: { reason: 'ready', binPath: '/usr/bin/gh', hint: '' },
        url: 'https://github.com/bilo-io/midnite-apps/issues/9',
      }),
    ).toEqual({
      ok: true,
      cli: { reason: 'ready', binPath: '/usr/bin/gh', hint: '' },
      error: null,
      url: 'https://github.com/bilo-io/midnite-apps/issues/9',
    });

    expect(
      schemas.AppIssueSubmitResultSchema.parse({
        ok: false,
        cli: { reason: 'not-installed', binPath: null, hint: '' },
        error: 'not authenticated',
      }),
    ).toEqual({
      ok: false,
      cli: { reason: 'not-installed', binPath: null, hint: '' },
      error: 'not authenticated',
      url: null,
    });
  });

  it('never collides with mstudio:diag:* or a future per-repo mstudio:issues:*', () => {
    expect(CHANNELS.reportSubmitIssue).toBe('mstudio:report:submit-issue');
    expect(Object.values(CHANNELS)).not.toContain('mstudio:issues:submit');
  });
});

describe('session history (Phase 67)', () => {
  const record = {
    id: 'sess-1',
    kind: 'shell' as const,
    title: 'midnite',
    cwd: '/Users/x/Dev/midnite',
    repoId: 'repo:/Users/x/Dev/midnite',
    createdAt: 1_700_000_000_000,
    closedAt: 1_700_000_060_000,
    exitCode: 0,
    reason: 'closed' as const,
    transcriptBytes: 0,
  };

  it('parses a record with no optionals and one with every optional', () => {
    expect(ClosedSessionSchema.parse(record)).toMatchObject({ id: 'sess-1' });
    expect(
      ClosedSessionSchema.parse({
        ...record,
        kind: 'agent',
        agentId: 'claude',
        name: 'build',
        surface: 'fab',
        exitCode: 130,
        reason: 'exited',
        transcriptBytes: 4096,
      }),
    ).toMatchObject({ agentId: 'claude', surface: 'fab', reason: 'exited' });
  });

  it('admits exactly three endings, and no fourth', () => {
    expect(ClosedSessionSchema.shape.reason.options).toEqual(['closed', 'exited', 'superseded']);
    expect(() => ClosedSessionSchema.parse({ ...record, reason: 'vanished' })).toThrow();
  });

  it('keeps exitCode nullable — a session can end without one being observed', () => {
    expect(ClosedSessionSchema.parse({ ...record, exitCode: null }).exitCode).toBeNull();
    expect(() => ClosedSessionSchema.parse({ ...record, exitCode: undefined })).toThrow();
  });

  it('carries the transcript as raw bytes, never base64', () => {
    const bytes = new Uint8Array([1, 2, 3]);
    expect(schemas.SessionsTranscriptResponse.parse({ bytes }).bytes).toBe(bytes);
    expect(() => schemas.SessionsTranscriptResponse.parse({ bytes: 'AQID' })).toThrow();
  });

  it('takes null on purge to mean every record, and rejects an empty id', () => {
    expect(schemas.SessionsPurgeRequest.parse({ sessionId: null })).toEqual({ sessionId: null });
    expect(() => schemas.SessionsPurgeRequest.parse({ sessionId: '' })).toThrow();
  });

  it('lets the renderer name only the two endings it can actually know', () => {
    // `'exited'` is main's own reading, taken from the pty's exit — the
    // renderer does not reliably know, so the wire does not let it claim so.
    expect(schemas.TerminalForgetRequest.parse({ sessionId: 'a' }).reason).toBeUndefined();
    expect(schemas.TerminalForgetRequest.parse({ sessionId: 'a', reason: 'superseded' })).toEqual({
      sessionId: 'a',
      reason: 'superseded',
    });
    expect(() => schemas.TerminalForgetRequest.parse({ sessionId: 'a', reason: 'exited' })).toThrow();
  });

  it('owns the mstudio:sessions:* prefix, and nothing else does', () => {
    expect(Object.values(CHANNELS).filter((n) => n.startsWith('mstudio:sessions:')).sort()).toEqual([
      'mstudio:sessions:conversation-id',
      'mstudio:sessions:history',
      'mstudio:sessions:purge',
      'mstudio:sessions:transcript',
    ]);
  });

  it('covers the sessions:conversation-id channel pair with schemas', () => {
    expect(
      schemas.SessionsConversationIdRequest.parse({
        sessionId: 'sess-1',
      }),
    ).toEqual({ sessionId: 'sess-1' });

    expect(
      schemas.SessionsConversationIdResponse.parse({
        conversationId: '00000000-0000-0000-0000-000000000000',
      }),
    ).toEqual({ conversationId: '00000000-0000-0000-0000-000000000000' });

    expect(
      schemas.SessionsConversationIdResponse.parse({
        conversationId: null,
      }),
    ).toEqual({ conversationId: null });
  });

  it('closedFromSession drops the fields a closed session cannot mean', () => {
    const narrowed = closedFromSession(
      {
        id: 'sess-1',
        kind: 'agent',
        agentId: 'claude',
        agentConversationId: 'c123',
        title: 'midnite',
        name: 'build',
        cwd: '/Users/x/Dev/midnite',
        repoId: 'repo:/Users/x/Dev/midnite',
        createdAt: 1_700_000_000_000,
        asleep: true,
        surface: 'kanban',
        taskRef: { projectId: 'p1', itemId: 'i1' },
      },
      { closedAt: 1_700_000_060_000, exitCode: 0, reason: 'closed', transcriptBytes: 12 },
    );

    // `asleep` is a claim about a process that no longer exists; `taskRef`
    // points at a board card a closed session cannot be re-attached to.
    expect(narrowed).not.toHaveProperty('asleep');
    expect(narrowed).not.toHaveProperty('taskRef');
    expect(narrowed).toMatchObject({
      agentId: 'claude',
      agentConversationId: 'c123',
      name: 'build',
      surface: 'kanban',
    });
    expect(ClosedSessionSchema.parse(narrowed)).toEqual(narrowed);
  });

  it('omits an absent optional rather than setting it undefined', () => {
    // An `agentId: undefined` key survives JSON.stringify as nothing at all,
    // but it is not the same object, and `toEqual` against a stored row is
    // exactly where that difference surfaces.
    const narrowed = closedFromSession(
      {
        id: 'sess-1',
        kind: 'shell',
        title: 'midnite',
        cwd: '/Users/x/Dev/midnite',
        repoId: 'repo:/Users/x/Dev/midnite',
        createdAt: 1_700_000_000_000,
      },
      { closedAt: 1, exitCode: null, reason: 'closed', transcriptBytes: 0 },
    );
    expect(Object.keys(narrowed)).not.toContain('agentId');
    expect(Object.keys(narrowed)).not.toContain('agentConversationId');
    expect(Object.keys(narrowed)).not.toContain('surface');
  });
});

describe('git argv guards (Phase 91 Themes B/C)', () => {
  it('refuses option-shaped refs, remotes and paths', () => {
    expect(schemas.SafeRefString.safeParse('--exec=x').success).toBe(false);
    expect(schemas.SafeRefString.safeParse('fix/issue#12').success).toBe(true);
    expect(schemas.SafeRefString.safeParse('a\nb').success).toBe(false);
    expect(schemas.CheckoutRequest.safeParse({ repoId: 'r', target: '--orphan' }).success).toBe(false);
    expect(schemas.FetchRequest.safeParse({ repoId: 'r', remote: '--upload-pack=x' }).success).toBe(false);
    expect(schemas.StageRequest.safeParse({ repoId: 'r', paths: ['--force'] }).success).toBe(false);
    expect(schemas.LogStartRequest.safeParse({ repoId: 'r', requestId: 'q', revisions: ['--all'] }).success).toBe(false);
  });

  it('PushRequest rejects a non-sha lease expectation', () => {
    const base = { repoId: 'r', forceWithLease: { ref: 'refs/heads/main', expect: 'HEAD' } };
    expect(schemas.PushRequest.safeParse(base).success).toBe(false);
    expect(schemas.PushRequest.safeParse({ ...base, forceWithLease: { ref: 'refs/heads/main', expect: 'abc1234' } }).success).toBe(true);
  });
});

describe('lock contract (Phase 91 Theme D)', () => {
  it('covers every lock channel with a schema', () => {
    expect(Object.keys(CHANNELS).filter((key) => key.startsWith('lock')).sort()).toEqual(
      ['lockGet', 'lockSet', 'lockSetPasscode', 'lockVerify'].sort(),
    );
    expect(schemas.LockSetRequest.safeParse(true).success).toBe(true);
    expect(schemas.LockStateSchema.safeParse({ locked: false, hasPasscode: true }).success).toBe(true);
    expect(schemas.LockSetPasscodeRequest.safeParse('1234').success).toBe(true);
    expect(schemas.LockSetPasscodeRequest.safeParse(null).success).toBe(true);
    expect(schemas.LockSetPasscodeRequest.safeParse('12').success).toBe(false);
    expect(schemas.LockSetPasscodeRequest.safeParse('abcd').success).toBe(false);
    expect(schemas.LockVerifyRequest.safeParse('').success).toBe(false);
  });
});

describe('report feature contract', () => {
  it('defaults a submit to Studio and refuses an app slug that is not one', () => {
    const base = { title: '[bug] x', body: 'b', kind: 'bug' as const };
    expect(schemas.AppIssueSubmitRequestSchema.parse(base).app).toBe('midnite-studio');
    expect(schemas.AppIssueSubmitRequestSchema.parse({ ...base, app: 'midnite-monitor' }).app).toBe('midnite-monitor');
    for (const app of ['studio', 'midnite-', "midnite-x' --label 'y", 'MIDNITE-STUDIO']) {
      expect(schemas.AppIssueSubmitRequestSchema.safeParse({ ...base, app }).success, app).toBe(false);
    }
  });

  it('opens only midnite-apps issue pages', () => {
    expect(schemas.ReportOpenUrlRequest.safeParse({ url: 'https://github.com/bilo-io/midnite-apps/issues/3' }).success).toBe(true);
    expect(schemas.ReportOpenUrlRequest.safeParse({ url: 'https://example.com/' }).success).toBe(false);
  });

  it('copies a report longer than the general clipboard cap', () => {
    const text = 'x'.repeat(schemas.CLIPBOARD_MAX_LENGTH + 1);
    expect(schemas.ReportCopyRequest.safeParse({ text }).success).toBe(true);
    expect(schemas.ReportCopyRequest.safeParse({ text: '' }).success).toBe(false);
  });

  it('declares its channels under mstudio:report:*', () => {
    for (const channel of [CHANNELS.reportGhStatus, CHANNELS.reportOpenUrl, CHANNELS.reportCopy, EVENT_CHANNELS.reportOpen]) {
      expect(channel).toMatch(/^mstudio:report:/);
    }
  });
});

describe('Free RAM contract (Phase 148 Theme C)', () => {
  const candidate = {
    id: 'broker:200',
    kind: 'lost-broker',
    label: 'Terminal broker 200',
    command: 'node broker.js',
    rssBytes: 1024,
    destructive: true,
  };

  it('accepts a plan with unmeasured candidates and rejects an unknown kind', () => {
    const unmeasured = { ...candidate, id: 'cache:renderer', kind: 'renderer-cache', command: null, rssBytes: null };
    expect(
      schemas.OptimizerFreeRamPlanResponse.safeParse({
        ok: true,
        value: { candidates: [candidate, unmeasured], totalRssBytes: 1024 },
      }).success,
    ).toBe(true);
    expect(schemas.FreeRamCandidateSchema.safeParse({ ...candidate, kind: 'idle-session' }).success).toBe(false);
  });

  it('the request carries candidate ids only: at least one, no pids', () => {
    expect(schemas.OptimizerFreeRamRequest.safeParse({ candidateIds: ['broker:200'] }).success).toBe(true);
    expect(schemas.OptimizerFreeRamRequest.safeParse({ candidateIds: [] }).success).toBe(false);
    const parsed = schemas.OptimizerFreeRamRequest.parse({ candidateIds: ['a'], pid: 1 });
    expect(parsed).toEqual({ candidateIds: ['a'] });
  });

  it('the response keeps a signed, nullable machine delta and a zero freed figure', () => {
    const measured = { beforeRssBytes: 10, afterRssBytes: 10, freedRssBytes: 0, machineFreeDeltaBytes: -4096 };
    expect(
      schemas.OptimizerFreeRamResponse.safeParse({ ok: true, value: { ended: [], measured, failures: [] } }).success,
    ).toBe(true);
    expect(
      schemas.OptimizerFreeRamResponse.safeParse({
        ok: true,
        value: { ended: [], measured: { ...measured, machineFreeDeltaBytes: null }, failures: [] },
      }).success,
    ).toBe(true);
    expect(
      schemas.OptimizerFreeRamResponse.safeParse({
        ok: true,
        value: { ended: [], measured: { ...measured, freedRssBytes: -1 }, failures: [] },
      }).success,
    ).toBe(false);
  });
});

describe('workspaces contract (Phase 155 Theme A)', () => {
  const descriptor = {
    id: '11111111-2222-4333-8444-555555555555',
    name: 'midnite',
    filePath: '/Users/dev/midnite/midnite.code-workspace',
    folderPath: '/Users/dev/midnite',
    members: [
      { path: '/Users/dev/midnite/studio', repoId: 'repo:/Users/dev/midnite/studio', missing: false },
    ],
    icon: null,
    color: 'blue',
  };

  it('namespaces all workspace channels under mstudio:workspace:*', () => {
    for (const channel of [
      CHANNELS.workspaceList,
      CHANNELS.workspaceCreate,
      CHANNELS.workspaceOpen,
      CHANNELS.workspaceForget,
      CHANNELS.workspaceDelete,
      CHANNELS.workspaceRename,
      CHANNELS.workspaceSetMeta,
      CHANNELS.workspaceAddRepo,
      CHANNELS.workspaceRemoveRepo,
      CHANNELS.workspacePickIcon,
      EVENT_CHANNELS.workspaceChanged,
    ]) {
      expect(channel).toMatch(/^mstudio:workspace:/);
    }
  });

  it('validates workspaceList response envelope', () => {
    expect(schemas.WorkspaceListResponse.safeParse({ ok: true, value: [descriptor] }).success).toBe(true);
    expect(schemas.WorkspaceListResponse.safeParse({ ok: false, kind: 'error', message: 'boom' }).success).toBe(true);
  });

  it('validates workspaceCreate request and rejects traversal names', () => {
    expect(schemas.WorkspaceCreateRequest.safeParse({ folderPath: '/Users/dev', name: 'my-ws' }).success).toBe(true);
    expect(schemas.WorkspaceCreateRequest.safeParse({ folderPath: '', name: 'my-ws' }).success).toBe(false);
    for (const bad of ['', '   ', '../evil', 'a/b', 'a\\b', '.', '..', '.code-workspace']) {
      expect(schemas.WorkspaceCreateRequest.safeParse({ folderPath: '/Users/dev', name: bad }).success, bad).toBe(false);
    }
    expect(schemas.WorkspaceCreateResponse.safeParse({ ok: true, value: descriptor }).success).toBe(true);
    expect(schemas.WorkspaceCreateResponse.safeParse({ ok: false, kind: 'error', message: 'exists' }).success).toBe(true);
  });

  it('validates workspaceOpen request (dialog or explicit filePath) and nullable response', () => {
    expect(schemas.WorkspaceOpenRequest.safeParse(undefined).success).toBe(true);
    expect(schemas.WorkspaceOpenRequest.safeParse({}).success).toBe(true);
    expect(schemas.WorkspaceOpenRequest.safeParse({ filePath: '/Users/dev/a.code-workspace' }).success).toBe(true);
    expect(schemas.WorkspaceOpenRequest.safeParse({ filePath: '' }).success).toBe(false);
    expect(schemas.WorkspaceOpenResponse.safeParse({ ok: true, value: null }).success).toBe(true);
    expect(schemas.WorkspaceOpenResponse.safeParse({ ok: true, value: descriptor }).success).toBe(true);
  });

  it('validates workspaceForget and workspaceDelete requests and envelopes', () => {
    expect(schemas.WorkspaceForgetRequest.safeParse({ id: descriptor.id }).success).toBe(true);
    expect(schemas.WorkspaceForgetRequest.safeParse({ id: '' }).success).toBe(false);
    expect(schemas.WorkspaceForgetResponse.safeParse({ ok: true }).success).toBe(true);
    expect(schemas.WorkspaceDeleteRequest.safeParse({ id: descriptor.id }).success).toBe(true);
    expect(schemas.WorkspaceDeleteRequest.safeParse({ id: '' }).success).toBe(false);
    expect(schemas.WorkspaceDeleteResponse.safeParse({ ok: true }).success).toBe(true);
    expect(schemas.WorkspaceDeleteResponse.safeParse({ ok: false, kind: 'error', message: 'denied' }).success).toBe(true);
  });

  it('validates workspaceRename request and response', () => {
    expect(schemas.WorkspaceRenameRequest.safeParse({ id: descriptor.id, name: 'renamed' }).success).toBe(true);
    expect(schemas.WorkspaceRenameRequest.safeParse({ id: descriptor.id, name: 'bad/name' }).success).toBe(false);
    expect(schemas.WorkspaceRenameResponse.safeParse({ ok: true, value: descriptor }).success).toBe(true);
  });

  it('validates workspaceSetMeta request (set, omit, or clear fields)', () => {
    expect(schemas.WorkspaceSetMetaRequest.safeParse({ id: descriptor.id, color: 'green' }).success).toBe(true);
    expect(schemas.WorkspaceSetMetaRequest.safeParse({ id: descriptor.id, icon: null, color: null }).success).toBe(true);
    expect(schemas.WorkspaceSetMetaRequest.safeParse({ id: '' }).success).toBe(false);
    expect(schemas.WorkspaceSetMetaResponse.safeParse({ ok: true, value: descriptor }).success).toBe(true);
  });

  it('validates workspaceAddRepo and workspaceRemoveRepo carry only id and repoId (no paths)', () => {
    expect(Object.keys(schemas.WorkspaceAddRepoRequest.shape).sort()).toEqual(['id', 'repoId']);
    expect(Object.keys(schemas.WorkspaceRemoveRepoRequest.shape).sort()).toEqual(['id', 'repoId']);
    expect(schemas.WorkspaceAddRepoRequest.safeParse({ id: descriptor.id, repoId: 'repo:/a' }).success).toBe(true);
    expect(schemas.WorkspaceAddRepoRequest.safeParse({ id: descriptor.id, repoId: '' }).success).toBe(false);
    expect(schemas.WorkspaceRemoveRepoRequest.safeParse({ id: descriptor.id, repoId: 'repo:/a' }).success).toBe(true);
    expect(schemas.WorkspaceAddRepoResponse.safeParse({ ok: true, value: descriptor }).success).toBe(true);
    expect(schemas.WorkspaceRemoveRepoResponse.safeParse({ ok: true, value: descriptor }).success).toBe(true);
  });

  it('validates workspacePickIcon request, response, and workspaceChanged event payload', () => {
    expect(schemas.WorkspacePickIconRequest.safeParse({ id: descriptor.id }).success).toBe(true);
    expect(schemas.WorkspacePickIconRequest.safeParse({ id: '' }).success).toBe(false);
    expect(schemas.WorkspacePickIconResponse.safeParse({ ok: true, value: null }).success).toBe(true);
    expect(schemas.WorkspacePickIconResponse.safeParse({ ok: true, value: descriptor }).success).toBe(true);
    expect(schemas.WorkspaceChangedPayload.safeParse([descriptor]).success).toBe(true);
  });
});
