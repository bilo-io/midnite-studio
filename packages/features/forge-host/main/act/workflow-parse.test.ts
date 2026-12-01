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
