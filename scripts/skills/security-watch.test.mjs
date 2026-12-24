// The security pass: grouping, the Electron and CISA checks, and the issue rewrite. Fixtures only; no gh, pnpm or network.
import { describe, expect, it } from 'vitest';

import { BEGIN, END, electronStatus, groupAudit, kevSince, lastPass, lockedElectron, renderBlock, updateBody } from './security-watch.mjs';

const adv = (id, module_name, severity, version, patched, path) => ({ id: 1, github_advisory_id: id, module_name, severity, title: id, patched_versions: patched, findings: [{ version, paths: [path] }] });
const REPORT = {
  metadata: { vulnerabilities: { critical: 0, high: 1, moderate: 2, low: 0 } },
  advisories: {
    1: adv('GHSA-mod1', 'hono', 'moderate', '4.13.7', '>=4.13.11', 'apps__gamedev>sdk>hono'),
    2: adv('GHSA-mod2', 'hono', 'moderate', '4.13.7', '>=4.13.16', 'apps__gamedev>sdk>hono'),
    3: adv('GHSA-high', 'domutils', 'high', '3.2.2', '>=4.1.0', 'apps__mobile>svg>domutils'),
  },
};
const BODY = ['Intro', '', '## Pass log', '- **2026-12-07 15:57 SAST** — first', '- **2026-12-12** — second', '', '## High / critical', '- [x] GHSA-mod1 done', ''].join('\n');
const LOG = '- **2026-12-24** · origin/main `abc`. `pnpm audit`: 0 critical.';
const block = (o = {}) => renderBlock({ date: '2026-12-24', sha: 'abc', groups: groupAudit(REPORT), countLine: 'x', electron: null, kev: [], since: '2026-12-12', ...o });

describe('groupAudit', () => {
  it('gives one row per package, worst first', () => {
    const groups = groupAudit(REPORT);
    expect(groups.map((g) => [g.package, g.severity, g.advisories.length])).toEqual([['domutils', 'high', 1], ['hono', 'moderate', 2]]);
    expect(groups[1].via).toEqual(['apps/gamedev › sdk']);
  });
  it('marks a package accepted only when every serious advisory is suppressed', () => {
    expect(groupAudit(REPORT, [{ advisory: 'GHSA-high', expires: '2027-01-22' }])[0].accepted).toBe('2027-01-22');
    const two = { advisories: { ...REPORT.advisories, 4: adv('GHSA-high2', 'domutils', 'critical', '3.2.2', '>=4.1.0', 'a>b') } };
    expect(groupAudit(two, [{ advisory: 'GHSA-high', expires: '2027-01-22' }])[0].accepted).toBeNull();
  });
  it('names an advisory that covers two release lines once, with the higher fix', () => {
    const [g] = groupAudit({ advisories: { 1: adv('GHSA-x', 'semver', 'moderate', '7.7.4', '>=7.8.6', 'a>b'), 2: adv('GHSA-x', 'semver', 'moderate', '6.3.1', '>=6.3.2', 'a>c') } });
    expect(g.advisories).toHaveLength(1);
    expect(g).toMatchObject({ versions: ['6.3.1', '7.7.4'], advisories: [{ fix: '>=7.8.6' }] });
  });
  it('returns null for a registry error, which is not the same as nothing found', () => {
    expect(groupAudit({ error: { code: 'E500' } })).toBeNull();
    expect(groupAudit({ advisories: {} })).toEqual([]);
  });
});

describe('the other sources', () => {
  it('compares the locked Electron with the newest stable one of its major, numerically', () => {
    expect(lockedElectron('packages:\n\n  electron@45.7.0:\n    x')).toBe('45.7.0');
    const feed = ['46.0.0', '45.10.0', '45.9.0', '45.7.0', '45.11.0-beta.1'].map((version) => ({ version, chrome: `c${version}`, date: '2026-12-01' }));
    expect(electronStatus(feed, '45.7.0')).toMatchObject({ behind: true, locked: { chromium: 'c45.7.0' }, newest: { version: '45.10.0' } });
    expect(electronStatus(feed, '45.10.0').behind).toBe(false);
    expect(electronStatus(feed, '44.0.0')).toBeNull();
  });
  it('keeps only exploited flaws that name this stack and are new since the last pass', () => {
    const v = (cveID, product, dateAdded) => ({ cveID, vendorProject: 'V', product, vulnerabilityName: `${product} flaw`, dateAdded });
    const feed = { vulnerabilities: [v('A', 'Vite', '2026-12-13'), v('B', 'Exchange', '2026-12-13'), v('C', 'Chromium', '2026-12-01'), v('D', 'Next.js', '2026-12-12'), v('E', 'Digital Editions', '2026-12-13')] };
    expect(kevSince(feed, '2026-12-12').map((k) => k.id)).toEqual(['D', 'A']);
  });
});

describe('renderBlock', () => {
  it('says NOT CHECKED for a source that gave no answer', () => {
    expect(block({ groups: null, kev: null }).match(/NOT CHECKED/g)).toHaveLength(3);
  });
  it('counts advisories the issue has not mentioned yet as new', () => {
    expect(block({ known: BODY })).toContain('open, 1 new');
  });
});

describe('updateBody', () => {
  it('reads the last pass date', () => expect(lastPass(BODY)).toBe('2026-12-12'));
  it('adds the log line and the block, and leaves every other line alone', () => {
    const next = updateBody(BODY, block(), LOG);
    expect(next.replace(`\n\n${block()}`, '').replace(`${LOG}\n`, '')).toBe(BODY);
    expect(next.indexOf(BEGIN)).toBeGreaterThan(next.indexOf(LOG));
    expect(next.indexOf(BEGIN)).toBeLessThan(next.indexOf('## High / critical'));
  });
  it('replaces rather than repeats on a second run the same day', () => {
    const once = updateBody(BODY, block(), LOG);
    const twice = updateBody(once, block({ notes: 'more' }), LOG.replace('abc', 'def'));
    for (const s of [BEGIN, END, '- **2026-12-24**']) expect(twice.split(s)).toHaveLength(2);
    expect(twice).toContain('more');
    expect(twice).toContain('`def`');
    expect(updateBody(once, block(), LOG)).toBe(once);
  });
  it('refuses an issue that is not the standing one, or has a broken marker pair', () => {
    expect(() => updateBody('hello', block(), LOG)).toThrow(/Pass log/);
    expect(() => updateBody(`${BODY}\n${BEGIN}`, block(), LOG)).toThrow(/markers/);
  });
});
