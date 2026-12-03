import { describe, expect, it } from 'vitest';

import { HOST_DEFAULT_CAPS, hostCapsNormalize, hostWatchdog, leftoverKind, parsePsRows, planHostReap, processTree } from './host-runner-caps';

const ACCOUNT = 402;

/**
 * A fake process table after a Playwright e2e job: the runner (100) started bash (101) which started node (102),
 * whose browser (200) was spawned detached and re-parented to launchd (1) when node died; an Electron app (300) with
 * a helper (301) did the same. 900 is the Mac owner's shell, 950 root's sudo above the runner.
 */
const ps = `
  0     1     0 /sbin/launchd
  0   950     1 sudo -n -u #402 -- /usr/bin/env -i forgejo-runner
402   100   950 /opt/homebrew/bin/forgejo-runner -c config.yaml one-job --wait
402   101   100 /bin/bash -e step.sh
402   102   101 node node_modules/.bin/playwright test --shard=1/4
402   200     1 /private/var/midnite-ci/jobs/job.x/home/Library/Caches/ms-playwright/chromium-1140/chrome-mac/Chromium.app/Contents/MacOS/Chromium --headless
402   300     1 /tmp/out/Midnite Studio.app/Contents/MacOS/Electron
402   301   300 /tmp/out/Midnite Studio.app/Contents/Frameworks/Electron Helper (Renderer).app/Contents/MacOS/Electron Helper (Renderer)
501   900     1 -zsh
`;

describe('hostCapsNormalize', () => {
  it('fills defaults: one hour, and caps every value into its range', () => {
    expect(hostCapsNormalize(undefined)).toEqual(HOST_DEFAULT_CAPS);
    expect(hostCapsNormalize({ timeoutMinutes: 10_000, maxProcesses: 1, killGraceSeconds: Number.NaN })).toEqual({
      ...HOST_DEFAULT_CAPS,
      timeoutMinutes: 360,
      maxProcesses: 64,
    });
  });
});

describe('planHostReap', () => {
  const rows = parsePsRows(ps);

  it('parses ps rows with spaces in the command', () => {
    expect(rows).toHaveLength(9);
    expect(rows.find((r) => r.pid === 301)?.command).toContain('Electron Helper (Renderer)');
  });

  it('kills every process the account owns, including the ones that escaped the job’s tree', () => {
    const plan = planHostReap(rows, { accountUid: ACCOUNT, jobPid: 100 });
    expect([...plan.kill].sort((a, b) => a - b)).toEqual([100, 101, 102, 200, 300, 301]);
    expect(plan.inJobTree.sort((a, b) => a - b)).toEqual([100, 101, 102]);
  });

  it('never touches another account’s process, even one it started', () => {
    const plan = planHostReap(rows, { accountUid: ACCOUNT });
    expect(plan.kill).not.toContain(950);
    expect(plan.kill).not.toContain(900);
    expect(plan.kill).not.toContain(1);
  });

  it('kills children before their parents', () => {
    const { kill } = planHostReap(rows, { accountUid: ACCOUNT });
    expect(kill.indexOf(102)).toBeLessThan(kill.indexOf(101));
    expect(kill.indexOf(101)).toBeLessThan(kill.indexOf(100));
    expect(kill.indexOf(301)).toBeLessThan(kill.indexOf(300));
  });

  it('names Electron and Playwright leftovers', () => {
    const kinds = Object.fromEntries(planHostReap(rows, { accountUid: ACCOUNT }).leftovers.map((l) => [l.pid, l.kind]));
    expect(kinds).toMatchObject({ 200: 'playwright-browser', 300: 'electron', 301: 'electron', 101: 'other' });
  });

  it('a process tree walk alone would miss the detached browser', () => {
    expect(processTree(rows, 100)).not.toContain(200);
  });
});

describe('leftoverKind', () => {
  it('reads crashpad as Electron and chrome-headless-shell as Playwright', () => {
    expect(leftoverKind('/x/chrome_crashpad_handler --monitor-self')).toBe('electron');
    expect(leftoverKind('/x/ms-playwright/chromium_headless_shell-1/chrome-headless-shell')).toBe('playwright-browser');
  });
});

describe('hostWatchdog', () => {
  const caps = { ...HOST_DEFAULT_CAPS, timeoutMinutes: 1, killGraceSeconds: 10 };
  it('runs, then terms at the limit, then kills after the grace', () => {
    expect(hostWatchdog(59, caps)).toBe('run');
    expect(hostWatchdog(60, caps)).toBe('term');
    expect(hostWatchdog(70, caps)).toBe('kill');
  });
});
