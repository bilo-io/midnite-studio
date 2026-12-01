import { describe, expect, it } from 'vitest';

import { parseWorkflow, skipReasonFor } from './workflow-parse';

const CI = `# CI
name: CI
on:
  push:
    branches: [main]
jobs:
  lint:
    name: Lint # trailing comment
    runs-on: ubuntu-24.04
    steps:
      - run: echo "runs-on: macos-14"
  test:
    runs-on: [self-hosted, linux]
    needs: lint
  e2e:
    runs-on:
      - macos-14
    needs: [lint, test]
  group:
    runs-on:
      group: big
      labels: x
  win:
    runs-on: "windows-latest"
env:
  A: 1
`;

describe('parseWorkflow', () => {
  const wf = parseWorkflow('.github/workflows/ci.yml', CI);
  it('reads the workflow and job names', () => {
    expect(wf.name).toBe('CI');
    expect(wf.jobs.map((j) => j.id)).toEqual(['lint', 'test', 'e2e', 'group', 'win']);
    expect(wf.jobs[0]).toMatchObject({ name: 'Lint', runsOn: ['ubuntu-24.04'], needs: [] });
  });
  it('reads flow lists, block lists and needs', () => {
    expect(wf.jobs[1]).toMatchObject({ runsOn: ['self-hosted', 'linux'], needs: ['lint'], skip: 'self-hosted' });
    expect(wf.jobs[2]).toMatchObject({ runsOn: ['macos-14'], needs: ['lint', 'test'], skip: 'macos' });
  });
  it('skips runner groups and windows, never a step that merely mentions macos', () => {
    expect(wf.jobs[3]?.skip).toBe('self-hosted');
    expect(wf.jobs[4]?.skip).toBe('windows');
    expect(wf.jobs[0]?.skip).toBeUndefined();
  });
  it('falls back to the file name and an empty job list', () => {
    expect(parseWorkflow('.github/workflows/x.yml', 'on: push\n')).toEqual({ file: '.github/workflows/x.yml', name: 'x.yml', jobs: [] });
  });
  it('keeps a matrix expression verbatim and does not skip it', () => {
    const w = parseWorkflow('w.yml', 'jobs:\n  b:\n    runs-on: ${{ matrix.os }}\n');
    expect(w.jobs[0]).toMatchObject({ runsOn: ['${{ matrix.os }}'] });
    expect(w.jobs[0]?.skip).toBeUndefined();
  });
});

describe('skipReasonFor', () => {
  it('classifies labels', () => {
    expect(skipReasonFor(['macos-latest'])).toBe('macos');
    expect(skipReasonFor(['ubuntu-latest'])).toBeUndefined();
  });
});

describe('matrix expansion', () => {
  const MATRIX = `name: M
jobs:
  build:
    name: Build
    runs-on: \${{ matrix.os }}
    strategy:
      fail-fast: false
      matrix:
        os: [ubuntu-24.04, macos-14]
        node:
          - 20
          - 22
        exclude:
          - os: macos-14
            node: 20
        include:
          - os: ubuntu-24.04
            node: 22
            extra: yes
          - os: windows-latest
            node: 18
    steps:
      - run: echo
  after:
    runs-on: ubuntu-24.04
    needs: build
`;
  it('expands the cross product minus excludes plus includes', () => {
    const w = parseWorkflow('.github/workflows/m.yml', MATRIX);
    const build = w.jobs.filter((j) => j.id === 'build');
    expect(build.map((j) => j.matrix)).toEqual([
      { os: 'ubuntu-24.04', node: '20' },
      { os: 'ubuntu-24.04', node: '22', extra: 'yes' },
      { os: 'macos-14', node: '22' },
      { os: 'windows-latest', node: '18' },
    ]);
    expect(build[0]!.name).toBe('Build (ubuntu-24.04, 20)');
    expect(build[0]!.runsOn).toEqual(['ubuntu-24.04']);
  });
  it('skips only the macOS and windows cells', () => {
    const build = parseWorkflow('w.yml', MATRIX).jobs.filter((j) => j.id === 'build');
    expect(build.map((j) => j.skip)).toEqual([undefined, undefined, 'macos', 'windows']);
  });
  it('leaves a job without a matrix, and an expression matrix, as one entry', () => {
    const w = parseWorkflow(
      'w.yml',
      `jobs:\n  a:\n    runs-on: ubuntu-24.04\n  b:\n    runs-on: ubuntu-24.04\n    strategy:\n      matrix:\n        os: \${{ fromJSON(needs.a.outputs.os) }}\n`,
    );
    expect(w.jobs.map((j) => [j.id, j.matrix])).toEqual([['a', undefined], ['b', undefined]]);
  });
  it('lists a macOS job as not runnable at parse time', () => {
    const w = parseWorkflow('w.yml', `jobs:\n  mac:\n    runs-on: macos-latest\n`);
    expect(w.jobs[0]!.skip).toBe('macos');
  });
});
