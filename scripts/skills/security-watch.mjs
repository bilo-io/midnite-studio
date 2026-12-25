#!/usr/bin/env node
// The recurring security pass behind `midnite-security-watch`: scan, compare with the standing "Security watch"
// issue, and rewrite that issue's generated block and pass log.
//
//   node scripts/skills/security-watch.mjs scan  [--issue N] [--json]                      read-only: findings + the block
//   node scripts/skills/security-watch.mjs update [--issue N] [--notes F] [--apply]        dry-run unless --apply
//     both: [--repo o/r] [--audit F] [--electron-feed F] [--kev-feed F] [--date YYYY-MM-DD] [--no-llm]
//
// Sources: `pnpm audit` (GitHub advisories, compromised npm versions included), the Electron release feed (which
// Chromium the locked Electron ships) and CISA's Known Exploited Vulnerabilities list. A source that cannot be
// read is reported as NOT CHECKED, never as clean, and `update --apply` refuses to run without the audit.
// The `--*-feed` / `--audit` flags read a saved copy instead. `--no-llm` is a no-op: there is no LLM use here.
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { mdTable } from './lib/format.mjs';
import { defaultRun, ghJson } from './lib/gh.mjs';
import { skillsConfig } from './lib/skills-config.mjs';

export const BEGIN = '<!-- security-watch:begin (generated, edit outside these markers) -->';
export const END = '<!-- security-watch:end -->';
const ELECTRON_FEED = 'https://releases.electronjs.org/releases.json';
const KEV_FEED = 'https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.json';
const SEVERITIES = ['critical', 'high', 'moderate', 'low', 'info'];
/** What a KEV entry has to name before it concerns this stack. */
const STACK = /\b(chrom(e|ium)|v8|electron|node\.?js|next\.?js|react|vite|npm|expo|sqlite|postgres(ql)?|openssl|curl|libwebp|ffmpeg|macos|apple|git)\b/i;

const cmpVersion = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

const bare = (range) => String(range).replace(/[^\d.]/g, '');

/** `pnpm audit --json` → one row per package, worst first; `accepted` when every high/critical is suppressed. */
export function groupAudit(report, suppressions = []) {
  if (!report?.advisories || typeof report.advisories !== 'object') return null;
  const accepted = new Map(suppressions.map((s) => [String(s.advisory), s]));
  const byPackage = new Map();
  for (const a of Object.values(report.advisories)) {
    const g = byPackage.get(a.module_name) ?? { package: a.module_name, versions: new Set(), advisories: [], via: new Set() };
    byPackage.set(a.module_name, g);
    for (const f of a.findings ?? []) {
      g.versions.add(f.version);
      for (const p of f.paths ?? []) g.via.add(p.split('>').slice(0, 2).join(' › ').replaceAll('__', '/'));
    }
    const id = a.github_advisory_id ?? String(a.id);
    // One advisory covering several release lines is several entries; name it once, with the highest fix.
    const seen = g.advisories.find((x) => x.id === id);
    if (seen) seen.fix = [seen.fix, a.patched_versions].sort((x, y) => cmpVersion(bare(x), bare(y))).at(-1);
    else g.advisories.push({ id, severity: a.severity, title: a.title, fix: a.patched_versions, accepted: accepted.get(id)?.expires ?? null });
  }
  const rank = (s) => (SEVERITIES.includes(s) ? SEVERITIES.indexOf(s) : SEVERITIES.length);
  return [...byPackage.values()]
    .map((g) => {
      g.advisories.sort((a, b) => rank(a.severity) - rank(b.severity) || a.id.localeCompare(b.id));
      const serious = g.advisories.filter((a) => rank(a.severity) <= 1);
      return {
        ...g,
        versions: [...g.versions].sort(cmpVersion),
        via: [...g.via].sort(),
        severity: g.advisories[0].severity,
        accepted: serious.length > 0 && serious.every((a) => a.accepted) ? serious.map((a) => a.accepted).sort()[0] : null,
      };
    })
    .sort((a, b) => rank(a.severity) - rank(b.severity) || b.advisories.length - a.advisories.length || a.package.localeCompare(b.package));
}

export const counts = (report) => {
  const v = report?.metadata?.vulnerabilities ?? {};
  return SEVERITIES.slice(0, 4).map((s) => `${v[s] ?? 0} ${s}`).join(' / ');
};

export const lockedElectron = (lockfile) => /^ {2}electron@(\d+\.\d+\.\d+)/m.exec(lockfile)?.[1] ?? null;

/** The locked Electron against the newest stable release of its own major. */
export function electronStatus(releases, locked) {
  const stable = releases.filter((r) => /^\d+\.\d+\.\d+$/.test(r.version));
  const mine = stable.find((r) => r.version === locked);
  const newest = stable.filter((r) => r.version.split('.')[0] === locked?.split('.')[0]).sort((a, b) => cmpVersion(b.version, a.version))[0];
  if (!mine || !newest) return null;
  const pick = (r) => ({ version: r.version, chromium: r.chrome, date: String(r.date ?? r.fullDate ?? '').slice(0, 10) });
  return { locked: pick(mine), newest: pick(newest), behind: cmpVersion(mine.version, newest.version) < 0 };
}

export const kevSince = (feed, since) =>
  (feed.vulnerabilities ?? [])
    .filter((v) => v.dateAdded >= since && STACK.test(`${v.vendorProject} ${v.product} ${v.vulnerabilityName}`))
    .map((v) => ({ id: v.cveID, name: v.vulnerabilityName, added: v.dateAdded }))
    .sort((a, b) => a.added.localeCompare(b.added) || a.id.localeCompare(b.id));

/** The date of the last line under "## Pass log". */
export const lastPass = (body) => {
  const log = /## Pass log\r?\n([\s\S]*?)(?=\r?\n## |$)/.exec(body)?.[1] ?? '';
  return [...log.matchAll(/^- \*\*(\d{4}-\d{2}-\d{2})/gm)].map((m) => m[1]).sort().at(-1) ?? null;
};

export function renderBlock({ date, sha, groups, countLine, electron, kev, since, notes = '', known = '' }) {
  const out = [BEGIN, `## Open now (${date}, main \`${sha}\`)`, ''];
  if (!groups) out.push('**Dependencies: NOT CHECKED**, `pnpm audit` gave no answer.');
  else if (!groups.length) out.push('**Dependencies:** no advisories.');
  else {
    out.push(`**Dependencies:** ${countLine}`, '');
    out.push(
      mdTable(
        ['Package', 'Installed', 'Worst', 'Advisories', 'Fixed in', 'Comes in through', 'State'],
        groups.map((g) => {
          const fixes = [...new Set(g.advisories.map((a) => a.fix))].sort((a, b) => cmpVersion(bare(a), bare(b)));
          const fresh = g.advisories.filter((a) => !known.includes(a.id)).length;
          return [
            `\`${g.package}\``,
            g.versions.join(', '),
            g.severity,
            g.advisories.map((a) => `[${a.id}](https://github.com/advisories/${a.id})`).join(', '),
            fixes.at(-1) ?? '?',
            `${g.via.slice(0, 2).join(', ')}${g.via.length > 2 ? ` +${g.via.length - 2}` : ''}`,
            g.accepted ? `accepted until ${g.accepted}` : fresh ? `open, ${fresh} new` : 'open',
          ];
        }),
      ),
    );
  }
  out.push('');
  if (!electron) out.push('**Electron: NOT CHECKED**, the release feed gave no answer for the locked version.');
  else {
    const { locked, newest, behind } = electron;
    out.push(
      `**Electron:** locked ${locked.version} (Chromium ${locked.chromium}, ${locked.date}). ` +
        (behind ? `Newest in the same major: ${newest.version} (Chromium ${newest.chromium}, ${newest.date}).` : 'That is the newest in its major.'),
    );
  }
  out.push('');
  if (!kev) out.push('**Exploited in the wild (CISA): NOT CHECKED**, the list could not be read.');
  else if (!kev.length) out.push(`**Exploited in the wild (CISA, added since ${since}):** none naming this stack.`);
  else out.push(`**Exploited in the wild (CISA, added since ${since}) naming this stack:**`, '', ...kev.map((k) => `- ${k.id}, ${k.name} (added ${k.added})`));
  if (notes.trim()) out.push('', notes.trim());
  out.push(END);
  return out.join('\n');
}

/** Replace the generated block (or insert it after the pass log) and add this pass to the log, once per date and sha. */
export function updateBody(body, block, logLine) {
  const text = body.replaceAll('\r\n', '\n');
  const log = /(## Pass log\n)([\s\S]*?)(?=\n## |\n<!-- security-watch:begin|$)/.exec(text);
  if (!log) throw new Error('the issue has no "## Pass log" section, so it is not the standing security issue');
  const key = logLine.split(' · ')[0];
  const kept = log[2].split('\n').filter((l) => l.trim() && !l.startsWith(key));
  let next = text.slice(0, log.index) + log[1] + [...kept, logLine].join('\n') + '\n' + text.slice(log.index + log[0].length);
  const from = next.indexOf(BEGIN);
  const to = next.indexOf(END);
  if (from >= 0 && to > from) return next.slice(0, from) + block + next.slice(to + END.length);
  if (from >= 0 || to >= 0) throw new Error('the issue has only one of the two security-watch markers; fix the body by hand first');
  const at = next.indexOf(logLine) + logLine.length;
  return `${next.slice(0, at)}\n\n${block}${next.slice(at)}`;
}

const arg = (argv, name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const attempt = async (label, fn, failures) => {
  try {
    return await fn();
  } catch (e) {
    failures.push(`${label}: ${String(e?.message ?? e).split('\n')[0]}`);
    return null;
  }
};
const download = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};
/** A saved copy when one is given, else the feed, tried twice: both are 1-2 MB and a slow line drops them. */
const readJson = async (file, url) => (file ? JSON.parse(readFileSync(file, 'utf8')) : download(url).catch(() => download(url)));
const pnpmAudit = () =>
  new Promise((resolve, reject) => {
    // It exits non-zero when it finds something; the JSON is on stdout either way.
    execFile('pnpm', ['audit', '--json'], { maxBuffer: 64 * 1024 * 1024, timeout: 300_000 }, (err, stdout) => {
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(err ?? new Error('pnpm audit printed no JSON'));
      }
    });
  });

async function findIssue(repo) {
  const r = await ghJson(['issue', 'list', '--repo', repo, '--state', 'open', '--search', '"Security watch" in:title', '--json', 'number,title']);
  if (!r.ok) throw new Error(`gh: ${r.message}`);
  const hits = r.data.filter((i) => /^Security watch/i.test(i.title));
  if (hits.length !== 1) throw new Error(`expected one open "Security watch" issue, found ${hits.length}; pass --issue N`);
  return hits[0].number;
}

export async function main(argv = process.argv.slice(2)) {
  const cmd = argv[0];
  if (cmd !== 'scan' && cmd !== 'update') {
    process.stderr.write('usage: security-watch.mjs scan|update [--issue N] [--notes F] [--apply] [--json] [--repo o/r] [--audit F] [--electron-feed F] [--kev-feed F] [--date D]\n');
    return 2;
  }
  const repo = arg(argv, '--repo') ?? skillsConfig().repo;
  const number = arg(argv, '--issue') ?? (await findIssue(repo));
  const issue = await ghJson(['issue', 'view', String(number), '--repo', repo, '--json', 'number,title,body,url']);
  if (!issue.ok) throw new Error(`gh: ${issue.message}`);
  const body = issue.data.body.replaceAll('\r\n', '\n');
  const date = arg(argv, '--date') ?? new Date().toISOString().slice(0, 10);
  const since = lastPass(body.replace(new RegExp(`^- \\*\\*${date}.*$`, 'gm'), '')) ?? date;
  const failures = [];
  const [report, releases, kevFeed] = await Promise.all([
    attempt('pnpm audit', () => (arg(argv, '--audit') ? readJson(arg(argv, '--audit')) : pnpmAudit()), failures),
    attempt('Electron releases', () => readJson(arg(argv, '--electron-feed'), ELECTRON_FEED), failures),
    attempt('CISA list', () => readJson(arg(argv, '--kev-feed'), KEV_FEED), failures),
  ]);
  const suppressions = JSON.parse(readFileSync('scripts/audit-suppressions.json', 'utf8'));
  const groups = groupAudit(report, suppressions);
  const sha = execFileSync('git', ['rev-parse', '--short=9', 'HEAD'], { encoding: 'utf8' }).trim();
  const electron = releases && electronStatus(releases, lockedElectron(readFileSync('pnpm-lock.yaml', 'utf8')));
  const kev = kevFeed && kevSince(kevFeed, since);
  const notes = arg(argv, '--notes') ? readFileSync(arg(argv, '--notes'), 'utf8') : '';
  const block = renderBlock({ date, sha, groups, countLine: counts(report), electron, kev, since, notes, known: body });
  for (const f of failures) process.stderr.write(`NOT CHECKED: ${f}\n`);

  if (cmd === 'scan') {
    process.stdout.write(argv.includes('--json') ? `${JSON.stringify({ issue: issue.data.number, url: issue.data.url, since, groups, electron, kev, failures }, null, 2)}\n` : `${block}\n`);
    return failures.length ? 3 : 0;
  }
  if (!groups) throw new Error('no audit result, so the issue is left as it was');
  const logLine = `- **${date}** · origin/main \`${sha}\`. \`pnpm audit\`: ${counts(report)}.${failures.length ? ` Not checked: ${failures.map((f) => f.split(':')[0]).join(', ')}.` : ''}`;
  const next = updateBody(body, block, logLine);
  if (!argv.includes('--apply')) {
    process.stdout.write(`${next}\n\n(dry run: #${issue.data.number} not changed; add --apply)\n`);
    return failures.length ? 3 : 0;
  }
  const dir = mkdtempSync(join(tmpdir(), 'security-watch-'));
  try {
    writeFileSync(join(dir, 'body.md'), next);
    await defaultRun(['issue', 'edit', String(issue.data.number), '--repo', repo, '--body-file', join(dir, 'body.md')]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  process.stdout.write(`updated ${issue.data.url}\n`);
  return failures.length ? 3 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().then(
    (c) => process.exit(c),
    (e) => {
      process.stderr.write(`security-watch: ${e?.stderr || e?.message || e}\n`);
      process.exit(1);
    },
  );
}
