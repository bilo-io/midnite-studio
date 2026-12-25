import { readFile, readdir } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

import { THREAT_FEED_PUBLIC_KEY_PEM, type SkillAuditFinding } from '@midnite/studio-shared';

import { agentAuditDirectory, createAgentAuditReader } from '../security/agent-audit';
import { auditSkillDirectory } from '../security/skills-audit';
import { discoverMcpServers } from '../security/mcp-discovery';
import { canonicalizeMcpConfig } from '../security/mcp-trust';
import type { VanguardFindingRef } from './checks/behaviour';
import { pinnedMajor, type ElectronPin } from './checks/electron-freshness';
import { parseSuppressions, type AuditSuppression } from './checks/lockfile-cves';
import { resolveLocalLockfileChanges } from './checks/lockfile-changes';
import type { GuardMcpServer } from './checks/threat-feed-checks';
import { createOsvClient, type FeedFetch } from './feeds/osv';
import { loadElectronMajors } from './feeds/electron-releases';
import { loadKev } from './feeds/kev';
import { loadThreatFeed } from './feeds/threat-feed';
import { loadUrlhausHosts } from './feeds/urlhaus';
import type { GuardInputResolverContext } from './inputs';
import { resolveHistorySecrets, type ExecCapped } from './history-secrets';
import { resolveDotfileSecrets, resolveListeningPorts, resolveMacConfig, resolveSshInputs } from './mac-probes';
import type { VisitedOrigin } from './checks/sites';
import { resolveInstalledSoftware, type ExecFile } from './software';
import { resolveLockfiles } from './lockfiles/discover';
import { resolveInstalledNodeModules } from './lockfiles/node-modules';

/** Where the signed feed will be published (the publishing workflow is still open in Theme C); `<url>.sig` sits beside it. Nothing is trusted until a key is built in. */
export const THREAT_FEED_URL = 'https://raw.githubusercontent.com/bilo-io/midnite-apps/main/midnite-studio/threat-feed/threat-feed.json';

/** Unpushed lockfile commits are looked for over a week, so a change does not read as resolved after one quiet day. */
const LOCKFILE_CHANGE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface GuardResolverOptions {
  userData: string;
  home: string;
  /** The repos open in the app right now. */
  repos: () => readonly string[] | Promise<readonly string[]>;
  /** The Phase 115 A seam for network calls; the sweep never reaches for a global `fetch`. */
  fetch: FeedFetch;
  /** Phase 115 F's switch for reading agent config (MCP discovery). */
  allowConfigRead?: () => boolean;
  /** Runs a binary for the installed-software inventory; without it that input has no resolver and is skipped. */
  exec?: ExecFile;
  /** Whether Guard may ask Apple for pending updates (the `guard-feeds` switch); absent: it may not. */
  allowUpdateCheck?: () => boolean;
  /**
   * The browser's visited origins since `sinceMs`, handed in by the composer (a feature never reaches Guard and Guard
   * never imports a feature). Without it `history` has no resolver and the sites check is skipped.
   */
  readBrowserHistory?: (sinceMs: number) => VisitedOrigin[] | Promise<VisitedOrigin[]>;
  /**
   * Theme D's opt-in `git log -p` secrets pass, read when the resolvers are built for a sweep. Absent or false: the
   * `historySecrets` input has no resolver, so the check is skipped and no git history is read.
   */
  scanGitHistory?: () => boolean;
  /** The bounded runner the history pass reads `git log` through; the runtime's `spawnCapped` by default. */
  execCapped?: ExecCapped;
  /** How far back the history sweep looks; Theme E's first-run default is 7 days. */
  historyWindowMs?: number;
  /** Vanguard's findings since `sinceMs`, from the shared ledger; without it the behaviour check skips its persistence/network correlation. */
  readVanguardFindings?: (sinceMs: number) => VanguardFindingRef[] | Promise<VanguardFindingRef[]>;
  /** The sweep window the behaviour check looks at; default 24 hours. The 30 days before it are the baseline. */
  windowMs?: number;
  now?: () => number;
  threatFeedUrl?: string;
  publicKeyPem?: string;
}

type Resolver = NonNullable<GuardInputResolverContext['resolvers']>[string];

async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch {
    return null;
  }
}

/** The raw command line (or URL) of an MCP entry: what the threat feed's `command` patterns are written against. */
function rawCommand(config: Record<string, unknown>): string {
  if (typeof config['url'] === 'string') return config['url'];
  const args = Array.isArray(config['args']) ? config['args'].map(String) : [];
  return [typeof config['command'] === 'string' ? config['command'] : '', ...args].filter((p) => p !== '').join(' ');
}

/** The directories whose children are skills or plugins: the three CLIs' user roots, each open repo's, and every installed Claude plugin's `skills`. */
async function skillRoots(home: string, repos: readonly string[]): Promise<string[]> {
  const roots = ['.claude', '.codex', '.agents'].flatMap((d) => [join(home, d, 'skills'), ...repos.map((r) => join(r, d, 'skills'))]);
  const manifest = await readText(join(home, '.claude', 'plugins', 'installed_plugins.json'));
  if (manifest !== null) {
    try {
      const plugins = (JSON.parse(manifest) as { plugins?: Record<string, unknown> }).plugins ?? {};
      for (const installs of Object.values(plugins)) {
        for (const i of Array.isArray(installs) ? installs : []) {
          const p = (i as { installPath?: unknown } | null)?.installPath;
          if (typeof p === 'string' && isAbsolute(p)) roots.push(join(p, 'skills'));
        }
      }
    } catch {
      // a malformed manifest lists no plugins
    }
  }
  return [...new Set(roots)];
}

/** Guard scans the first megabyte of each text file; a larger file is truncated, not skipped. */
const SKILL_TEXT_CAP = 1024 * 1024;

/** Audits every skill directory under {@link skillRoots}; an unreadable root is simply empty, so a Mac with no skills is a clean `[]`. */
async function auditInstalledSkills(home: string, repos: readonly string[]): Promise<SkillAuditFinding[]> {
  const out: SkillAuditFinding[] = [];
  for (const root of await skillRoots(home, repos)) {
    let entries;
    try {
      entries = await readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      // A symlinked entry could point anywhere (a hostile repo's `.claude/skills/x -> ~`), so it is never followed.
      if (e.isDirectory()) out.push(...(await auditSkillDirectory(join(root, e.name), { maxTextBytes: SKILL_TEXT_CAP, omitCommandText: true }).catch(() => [])));
    }
  }
  return out;
}

/** Every `electron` pin in an open repo's root, `packages/*` and `apps/*` package.json files (where this suite writes them). */
async function readElectronPins(repo: string): Promise<ElectronPin[]> {
  const files = ['package.json'];
  for (const dir of ['packages', 'apps']) {
    try {
      for (const entry of await readdir(join(repo, dir), { withFileTypes: true })) if (entry.isDirectory()) files.push(`${dir}/${entry.name}/package.json`);
    } catch {
      // no such directory
    }
  }
  const out: ElectronPin[] = [];
  for (const file of files) {
    const text = await readText(join(repo, file));
    if (text === null) continue;
    try {
      const pkg = JSON.parse(text) as { dependencies?: Record<string, unknown>; devDependencies?: Record<string, unknown> };
      const range = pkg.dependencies?.['electron'] ?? pkg.devDependencies?.['electron'];
      const major = typeof range === 'string' ? pinnedMajor(range) : null;
      if (typeof range === 'string' && major !== null) out.push({ file, repo, range, major });
    } catch {
      // a malformed package.json pins nothing
    }
  }
  return out;
}

/**
 * The input resolvers for one sweep (build a fresh set per sweep: `lockfiles` and `installedPackages` are read
 * once and shared by the checks and by the OSV query). Every resolver either returns real data or throws, which the
 * runner records as a skipped input; none returns an empty stand-in.
 */
export function createGuardResolvers(options: GuardResolverOptions): Record<string, Resolver> {
  const repos = async (): Promise<readonly string[]> => options.repos();
  let lockfiles: ReturnType<typeof resolveLockfiles> | null = null;
  const lockedPackages = (): ReturnType<typeof resolveLockfiles> => (lockfiles ??= repos().then((list) => {
      // No open repo means nothing was looked at, which must not read as a clean sweep that resolves old findings.
      if (list.length === 0) throw new Error('no repository is open');
      return resolveLockfiles(list);
    }));

  const exec = options.exec;
  return {
    ...(exec
      ? {
          installedSoftware: () => resolveInstalledSoftware(exec),
          ports: () => resolveListeningPorts(exec),
          macConfig: () => resolveMacConfig(exec, options.allowUpdateCheck ? { allowUpdateCheck: options.allowUpdateCheck } : {}),
          sshKeys: () => resolveSshInputs(exec, options.home),
          localLockfileChanges: async () => resolveLocalLockfileChanges(exec, await repos(), (options.now ?? Date.now)() - LOCKFILE_CHANGE_WINDOW_MS),
        }
      : {}),
    ...(options.readBrowserHistory
      ? { history: async () => options.readBrowserHistory!((options.now ?? Date.now)() - (options.historyWindowMs ?? 7 * 24 * 60 * 60 * 1000)) }
      : {}),
    auditTrail: async () => {
      const now = (options.now ?? Date.now)();
      const windowStart = now - (options.windowMs ?? 24 * 60 * 60 * 1000);
      const reader = createAgentAuditReader({ directory: agentAuditDirectory(options.userData) });
      // Two reads, so a busy window cannot crowd the baseline out of the newest-1000 cap (which would leave the
      // unusual-hours rule silently inert).
      const [recent, earlier] = await Promise.all([
        reader.list({ since: windowStart, limit: 1000 }),
        reader.list({ since: windowStart - 30 * 24 * 60 * 60 * 1000, until: windowStart, limit: 1000 }),
      ]);
      return { records: [...earlier.records, ...recent.records], windowStart, now };
    },
    ...(options.readVanguardFindings
      ? { vanguardFindings: async () => options.readVanguardFindings!((options.now ?? Date.now)() - (options.windowMs ?? 24 * 60 * 60 * 1000)) }
      : {}),
    dotfileSecrets: async () => resolveDotfileSecrets(options.home, await repos()),
    ...(options.scanGitHistory?.() ? { historySecrets: async () => resolveHistorySecrets(await repos(), options.execCapped) } : {}),
    lockfiles: () => lockedPackages(),
    installedPackages: async () => resolveInstalledNodeModules(await repos()),
    osv: async () => {
      const packages = await lockedPackages();
      return createOsvClient({ fetch: options.fetch, cacheDir: join(options.userData, 'security', 'feeds', 'osv') }).query(packages);
    },
    electronPins: async () => {
      const list = await repos();
      if (list.length === 0) throw new Error('no repository is open');
      return (await Promise.all(list.map(readElectronPins))).flat();
    },
    electronMajors: () => loadElectronMajors({ fetch: options.fetch, cacheDir: join(options.userData, 'security', 'feeds', 'electron') }),
    phishingHosts: () => loadUrlhausHosts({ fetch: options.fetch, cacheDir: join(options.userData, 'security', 'feeds', 'urlhaus') }),
    kev: () => loadKev({ fetch: options.fetch, cacheDir: join(options.userData, 'security', 'feeds', 'kev') }),
    suppressions: async (): Promise<AuditSuppression[]> => {
      const out: AuditSuppression[] = [];
      for (const repo of await repos()) {
        const text = await readText(join(repo, 'scripts', 'audit-suppressions.json'));
        if (text === null) continue;
        try {
          out.push(...parseSuppressions(JSON.parse(text)));
        } catch {
          // a malformed file suppresses nothing
        }
      }
      return out;
    },
    threatFeed: async () => {
      const publicKeyPem = options.publicKeyPem ?? THREAT_FEED_PUBLIC_KEY_PEM;
      if (publicKeyPem === '') throw new Error('no trusted threat-feed key is built in yet');
      const result = await loadThreatFeed({
        fetch: options.fetch,
        cacheDir: join(options.userData, 'security', 'feeds', 'threat'),
        url: options.threatFeedUrl ?? THREAT_FEED_URL,
        publicKeyPem,
      });
      if (!result.ok) throw new Error(result.reason);
      return result.feed;
    },
    skillAudits: async () => {
      if (options.allowConfigRead && !options.allowConfigRead()) throw new Error('reading agent config is switched off');
      return auditInstalledSkills(options.home, await repos());
    },
    mcpServers: async (): Promise<GuardMcpServer[]> => {
      if (options.allowConfigRead && !options.allowConfigRead()) throw new Error('reading agent config is switched off');
      const seen = new Set<string>();
      const out: GuardMcpServer[] = [];
      for (const repoPath of await repos()) {
        for (const server of await discoverMcpServers({ repoPath, home: options.home, readFile: readText })) {
          const key = `${server.sourcePath}\0${server.serverName}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ serverName: server.serverName, command: rawCommand(server.config), configHash: canonicalizeMcpConfig(server.config).hash });
        }
      }
      return out;
    },
  };
}
