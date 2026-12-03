import { describe, expect, it } from 'vitest';

import { hostToolCacheLinkCommands, hostToolchainFindings, jobSetupUses, versionSatisfied } from './host-runner-toolchain';

/** Shaped like this repo's `gate-native` job. */
const workflow = `
name: CI
on: [push]
jobs:
  gate-native:
    runs-on: macos-15
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1 # v4.3.0
        with:
          version: 10.34.9
      - name: node
        uses: actions/setup-node@v7
        with:
          node-version: 24.22.3
          cache: pnpm
      - uses: ./.github/actions/local
      - uses: actions/setup-python@v5
        with:
          python-version: \${{ matrix.py }}
      - uses: maxim-lobanov/setup-xcode@v1
  other:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/setup-go@v5
`;

const protoHome = '/Library/Application Support/Midnite/host-runner/toolchain/proto';

describe('jobSetupUses', () => {
  it('reads one job’s actions with their with: scalars, skipping local actions', () => {
    const uses = jobSetupUses(workflow, 'gate-native');
    expect(uses.map((u) => u.action)).toEqual(['actions/checkout', 'pnpm/action-setup', 'actions/setup-node', 'actions/setup-python', 'maxim-lobanov/setup-xcode']);
    expect(uses[1]!.with).toEqual({ version: '10.34.9' });
    expect(uses[2]!.with).toEqual({ 'node-version': '24.22.3', cache: 'pnpm' });
  });

  it('does not read another job’s steps, and answers [] for an unknown job', () => {
    expect(jobSetupUses(workflow, 'other').map((u) => u.action)).toEqual(['actions/setup-go']);
    expect(jobSetupUses(workflow, 'nope')).toEqual([]);
  });

  it('finds a job by its display name, which is what Forgejo’s job listing gives', () => {
    const named = workflow.replace('  other:\n    runs-on', '  other:\n    name: Go tests\n    runs-on');
    expect(jobSetupUses(named, 'Go tests').map((u) => u.action)).toEqual(['actions/setup-go']);
    // A step's name never matches a job.
    expect(jobSetupUses(named, 'node')).toEqual([]);
  });
});

describe('versionSatisfied', () => {
  it('matches by version prefix and treats aliases as any installed version', () => {
    expect(versionSatisfied('24', ['24.22.2'])).toBe(true);
    expect(versionSatisfied('24.22.3', ['24.22.2'])).toBe(false);
    expect(versionSatisfied('3.12.x', ['3.12.4'])).toBe(true);
    expect(versionSatisfied('lts/*', ['22.1.0'])).toBe(true);
    expect(versionSatisfied(null, [])).toBe(false);
  });
});

describe('hostToolchainFindings', () => {
  const uses = jobSetupUses(workflow, 'gate-native');

  it('reports each tool the host toolchain lacks, with the admin command that installs it', () => {
    const findings = hostToolchainFindings({ job: 'gate-native', uses, inventory: { proto: { node: ['24.22.2'], pnpm: ['10.34.9'] }, brew: [], xcode: false }, protoHome });
    expect(findings.map((f) => [f.tool, f.version])).toEqual([
      ['node', '24.22.3'],
      ['python', null],
      ['xcode', null],
    ]);
    expect(findings[0]!.fix).toBe(`sudo env PROTO_HOME='${protoHome}' /opt/homebrew/bin/proto install node 24.22.3`);
    expect(findings[2]!.fix).toBeNull();
  });

  it('is empty when the toolchain has everything', () => {
    expect(
      hostToolchainFindings({ job: 'gate-native', uses, inventory: { proto: { node: ['24.22.3'], pnpm: ['10.34.9'], python: ['3.12.4'] }, brew: [], xcode: true }, protoHome }),
    ).toEqual([]);
  });
});

describe('hostToolCacheLinkCommands', () => {
  it('links proto’s node into the GitHub tool-cache layout with its .complete marker', () => {
    const cmds = hostToolCacheLinkCommands({ protoHome: '/t/proto', toolCache: '/t/hostedtoolcache', nodeVersions: ['24.22.3', 'latest'] });
    expect(cmds).toEqual(['sudo mkdir -p /t/hostedtoolcache/node/24.22.3', 'sudo ln -sfn /t/proto/tools/node/24.22.3 /t/hostedtoolcache/node/24.22.3/arm64', 'sudo touch /t/hostedtoolcache/node/24.22.3/arm64.complete']);
  });
});
