import { describe, expect, it } from 'vitest';

import { routeRunsOn } from './host-runner-labels';
import { hostJobDecision, parseCollaboratorPermission, parseHostRunFacts, type HostJobFacts } from './host-runner-trust';

const policy = { trustedRepos: ['bilo/midnite-studio'] };
const isHost = (runsOn: readonly string[]) => routeRunsOn(runsOn, { hostRunner: true }).kind === 'host';

const facts = (over: Partial<HostJobFacts> = {}): HostJobFacts => ({
  repo: 'bilo/midnite-studio',
  runsOn: ['macos-14'],
  event: 'push',
  forkPullRequest: false,
  awaitingApproval: false,
  triggerUser: 'bilo',
  triggerPermission: 'owner',
  ...over,
});

describe('routeRunsOn', () => {
  it('keeps Theme D’s skip when no host runner is set up', () => {
    expect(routeRunsOn(['macos-14'], { hostRunner: false })).toEqual({ kind: 'skip', reason: 'macos' });
    expect(routeRunsOn(['ubuntu-latest'], { hostRunner: false })).toEqual({ kind: 'container' });
  });

  it('routes the mapped macOS labels to the host runner once one is set up', () => {
    for (const l of ['macos-latest', 'macos-14', 'macos-15', 'MACOS-15']) expect(routeRunsOn([l], { hostRunner: true }).kind).toBe('host');
  });

  it('leaves Intel, sized and mixed macOS labels unrouted, and never routes Windows or self-hosted', () => {
    expect(routeRunsOn(['macos-13'], { hostRunner: true })).toEqual({ kind: 'skip', reason: 'macos' });
    expect(routeRunsOn(['macos-14-xlarge'], { hostRunner: true })).toEqual({ kind: 'skip', reason: 'macos' });
    expect(routeRunsOn(['macos-14', 'self-hosted'], { hostRunner: true })).toEqual({ kind: 'skip', reason: 'macos' });
    expect(routeRunsOn(['windows-latest'], { hostRunner: true })).toEqual({ kind: 'skip', reason: 'windows' });
  });
});

describe('hostJobDecision', () => {
  it('runs a push by a writer on a trusted repo', () => {
    expect(hostJobDecision(facts(), policy, isHost)).toEqual({ run: true });
    expect(hostJobDecision(facts({ triggerPermission: 'write', repo: 'Bilo/Midnite-Studio' }), policy, isHost)).toEqual({ run: true });
  });

  it('refuses an untrusted repo before anything else', () => {
    expect(hostJobDecision(facts({ repo: 'someone/else' }), policy, isHost)).toMatchObject({ run: false, reason: 'untrusted-repo' });
  });

  it('refuses a job that is not on a host label', () => {
    expect(hostJobDecision(facts({ runsOn: ['ubuntu-latest'] }), policy, isHost)).toMatchObject({ run: false, reason: 'not-a-host-job' });
  });

  it('refuses a fork pull request even when it was approved and its author can write', () => {
    expect(hostJobDecision(facts({ event: 'pull_request', forkPullRequest: true, triggerPermission: 'admin' }), policy, isHost)).toMatchObject({ run: false, reason: 'fork-pr' });
  });

  it('refuses a non-collaborator and a read-only collaborator', () => {
    expect(hostJobDecision(facts({ triggerPermission: 'none' }), policy, isHost)).toMatchObject({ run: false, reason: 'not-collaborator' });
    expect(hostJobDecision(facts({ triggerPermission: 'read' }), policy, isHost)).toMatchObject({ run: false, reason: 'not-collaborator' });
  });

  it('refuses a run still waiting for approval', () => {
    expect(hostJobDecision(facts({ awaitingApproval: true }), policy, isHost)).toMatchObject({ run: false, reason: 'awaiting-approval' });
  });

  it('fails closed on any fact the forge did not give', () => {
    for (const missing of ['event', 'forkPullRequest', 'awaitingApproval', 'triggerUser', 'triggerPermission'] as const)
      expect(hostJobDecision(facts({ [missing]: null }), policy, isHost)).toMatchObject({ run: false, reason: 'unverifiable' });
  });
});

describe('parseHostRunFacts', () => {
  it('reads Forgejo’s ActionRun', () => {
    expect(parseHostRunFacts({ event: 'push', is_fork_pull_request: false, need_approval: false, approved_by: 0, trigger_user: { login: 'bilo' } })).toEqual({
      event: 'push',
      forkPullRequest: false,
      awaitingApproval: false,
      triggerUser: 'bilo',
    });
  });

  it('counts an approved run as no longer waiting', () => {
    expect(parseHostRunFacts({ event: 'pull_request', is_fork_pull_request: true, need_approval: true, approved_by: 7, trigger_user: { login: 'x' } }).awaitingApproval).toBe(false);
  });

  it('cannot clear a pull request whose fork flag is missing, but a push needs none', () => {
    expect(parseHostRunFacts({ event: 'pull_request', need_approval: false, trigger_user: { login: 'x' } }).forkPullRequest).toBeNull();
    expect(parseHostRunFacts({ event: 'push', need_approval: false, trigger_user: { login: 'x' } }).forkPullRequest).toBe(false);
  });

  it('reads garbage as unknown', () => {
    expect(parseHostRunFacts(null)).toEqual({ event: null, forkPullRequest: null, awaitingApproval: null, triggerUser: null });
    expect(parseHostRunFacts({ event: 3, trigger_user: 'bilo' })).toMatchObject({ event: null, triggerUser: null });
  });
});

describe('parseCollaboratorPermission', () => {
  it('maps a 404 to none and anything unreadable to null', () => {
    expect(parseCollaboratorPermission(200, { permission: 'write' })).toBe('write');
    expect(parseCollaboratorPermission(404, null)).toBe('none');
    expect(parseCollaboratorPermission(500, { permission: 'write' })).toBeNull();
    expect(parseCollaboratorPermission(200, { permission: 'superuser' })).toBeNull();
  });
});

describe('acceptance (L): a fork pull request’s macOS job is refused by the decision path', () => {
  it('routes the job to the host runner, reads the forge’s run, and refuses it', () => {
    const runsOn = ['macos-15'];
    expect(routeRunsOn(runsOn, { hostRunner: true }).kind).toBe('host');
    const run = { event: 'pull_request', is_fork_pull_request: true, need_approval: true, approved_by: 1, trigger_user: { login: 'stranger' } };
    const decision = hostJobDecision(
      { repo: 'bilo/midnite-studio', runsOn, ...parseHostRunFacts(run), triggerPermission: parseCollaboratorPermission(404, null) },
      policy,
      isHost,
    );
    expect(decision).toMatchObject({ run: false, reason: 'fork-pr' });
  });
});
