import { describe, expect, it } from 'vitest';

import {
  HOST_RUNNER_ACCOUNT,
  hostIsolationFindings,
  hostRunnerAccountSteps,
  hostRunnerGuarantees,
  hostRunnerLayout,
  parseDsclIds,
  pickHostRunnerId,
  shq,
} from './host-runner-account';

const layout = hostRunnerLayout('/Users/me/Midnite/Git');

describe('shq', () => {
  it('leaves plain words bare and single-quotes the rest', () => {
    expect(shq('/usr/bin/false')).toBe('/usr/bin/false');
    expect(shq('Midnite CI')).toBe("'Midnite CI'");
    expect(shq("it's")).toBe(`'it'\\''s'`);
    expect(shq('*')).toBe("'*'");
  });
});

describe('account ids', () => {
  const users = parseDsclIds('_www                     70\nroot 0\nme   501\n_hidden 400\nbad line here\n');
  const groups = parseDsclIds('staff 20\n_g 401\n');

  it('parses dscl -list output and skips what it cannot read', () => {
    expect(users.get('me')).toBe(501);
    expect(users.has('bad')).toBe(false);
  });

  it('picks the first id free as both uid and gid in 400–499', () => {
    expect(pickHostRunnerId(users, groups)).toBe(402);
  });

  it('keeps the account’s own id on a re-run', () => {
    expect(pickHostRunnerId(new Map([[HOST_RUNNER_ACCOUNT, 450]]), groups)).toBe(450);
  });

  it('answers null when the range is full', () => {
    const full = new Map(Array.from({ length: 100 }, (_, i) => [`u${i}`, 400 + i] as const));
    expect(pickHostRunnerId(full, new Map())).toBeNull();
  });
});

describe('hostRunnerAccountSteps', () => {
  const steps = hostRunnerAccountSteps(402, layout);
  const all = steps.flatMap((s) => s.commands).join('\n');

  it('creates a hidden, password-less, shell-less account in its own group, never staff', () => {
    expect(all).toContain(`sudo dscl . -create /Users/${HOST_RUNNER_ACCOUNT} PrimaryGroupID 402`);
    expect(all).toContain(`sudo dscl . -create /Groups/${HOST_RUNNER_ACCOUNT} PrimaryGroupID 402`);
    expect(all).toContain(`UserShell /usr/bin/false`);
    expect(all).toContain(`Password '*'`);
    expect(all).toContain(`IsHidden 1`);
    expect(all).not.toMatch(/staff|sysadminctl|admin\b/);
  });

  it('gives it a root-owned home it cannot write and a root-owned job root', () => {
    expect(all).toContain(`sudo install -d -o root -g wheel -m 0755 /private/var/${HOST_RUNNER_ACCOUNT}`);
    expect(all).toContain(`-m 0711 /private/var/${HOST_RUNNER_ACCOUNT}/jobs`);
  });

  it('closes the owner’s home as the owner, without sudo', () => {
    const own = steps.find((s) => !s.admin)!;
    expect(own.commands).toEqual(['chmod o-rwx "$HOME"']);
  });

  it('refuses an id outside the hidden range', () => {
    expect(() => hostRunnerAccountSteps(501, layout)).toThrow();
  });
});

describe('hostIsolationFindings', () => {
  const good = { account: { uid: 402, primaryGid: 402, shell: '/usr/bin/false', groups: [HOST_RUNNER_ACCOUNT] }, ownerHomeMode: 0o750, volumesIgnoringOwnership: [] };

  it('passes a correctly set up Mac', () => {
    expect(hostIsolationFindings(good).every((f) => f.ok)).toBe(true);
  });

  it('flags a missing account and nothing else', () => {
    expect(hostIsolationFindings({ ...good, account: null })).toEqual([expect.objectContaining({ id: 'account', ok: false })]);
  });

  it('flags admin, staff, a login shell, an open home and ownership-ignoring volumes', () => {
    const bad = hostIsolationFindings({
      account: { uid: 402, primaryGid: 20, shell: '/bin/zsh', groups: ['staff', 'admin'] },
      ownerHomeMode: 0o755,
      volumesIgnoringOwnership: ['/Volumes/Backup'],
    });
    expect(bad.filter((f) => !f.ok).map((f) => f.id)).toEqual(['not-admin', 'own-group', 'no-shell', 'owner-home', 'volumes']);
  });
});

describe('hostRunnerGuarantees', () => {
  it('states plainly which container guarantees do not hold on the host', () => {
    const g = hostRunnerGuarantees();
    expect(g.filter((x) => x.status === 'does-not-hold').map((x) => x.id)).toEqual(['no-host-mounts', 'egress', 'kernel']);
  });
});
