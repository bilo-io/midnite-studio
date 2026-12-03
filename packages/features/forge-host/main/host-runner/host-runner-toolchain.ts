import { shq } from './host-runner-account';

/**
 * The host runner's toolchain (Phase 119 Theme L.5). GitHub's macOS image ships node, python, go, ruby, Java and
 * Xcode preinstalled, and its `setup-*` actions mostly pick a preinstalled version rather than download one. On this
 * Mac the same tools come from `proto` (or Homebrew where proto has no plugin), installed by an administrator into a
 * root-owned, read-only `PROTO_HOME` the account uses (`<toolchain>/proto`), with node also linked into a
 * GitHub-style tool cache (`<toolchain>/hostedtoolcache`) so `actions/setup-node` finds it without a download.
 *
 * A job cannot install into that toolchain: it is read-only to the account, by design (a job that could would leave
 * something behind for the next one). So a version a job asks for that is not installed is a compatibility finding
 * before the job runs, as Theme D's are, with the admin command that installs it.
 *
 * Pure: the workflow text, the job id and the inventory come in; findings and commands go out.
 */

export type HostToolProvider = 'proto' | 'brew' | 'manual';

export type SetupActionSpec = {
  tool: string;
  provider: HostToolProvider;
  /** The `with:` inputs that name a version, in the order the action reads them. */
  versionInputs: readonly string[];
  /** The Homebrew formula, for `brew` tools. */
  formula?: string;
};

/** The `setup-*` actions a GitHub macOS workflow uses, keyed by `owner/repo` (any ref). */
export const HOST_SETUP_ACTIONS: Readonly<Record<string, SetupActionSpec>> = {
  'actions/setup-node': { tool: 'node', provider: 'proto', versionInputs: ['node-version', 'node-version-file'] },
  'pnpm/action-setup': { tool: 'pnpm', provider: 'proto', versionInputs: ['version'] },
  'actions/setup-python': { tool: 'python', provider: 'proto', versionInputs: ['python-version', 'python-version-file'] },
  'actions/setup-go': { tool: 'go', provider: 'proto', versionInputs: ['go-version', 'go-version-file'] },
  'oven-sh/setup-bun': { tool: 'bun', provider: 'proto', versionInputs: ['bun-version'] },
  'denoland/setup-deno': { tool: 'deno', provider: 'proto', versionInputs: ['deno-version'] },
  'ruby/setup-ruby': { tool: 'ruby', provider: 'proto', versionInputs: ['ruby-version'] },
  'dtolnay/rust-toolchain': { tool: 'rust', provider: 'proto', versionInputs: ['toolchain'] },
  'actions-rust-lang/setup-rust-toolchain': { tool: 'rust', provider: 'proto', versionInputs: ['toolchain'] },
  'moonrepo/setup-toolchain': { tool: 'proto', provider: 'proto', versionInputs: [] },
  'actions/setup-java': { tool: 'java', provider: 'brew', formula: 'openjdk', versionInputs: ['java-version'] },
  'actions/setup-dotnet': { tool: 'dotnet', provider: 'brew', formula: 'dotnet', versionInputs: ['dotnet-version'] },
  'maxim-lobanov/setup-xcode': { tool: 'xcode', provider: 'manual', versionInputs: ['xcode-version'] },
};

export type SetupUse = { action: string; ref: string; with: Record<string, string> };

const indentOf = (line: string): number => line.length - line.trimStart().length;
const unquote = (v: string): string => {
  const t = v.trim();
  return t.length >= 2 && (t[0] === '"' || t[0] === "'") && t[t.length - 1] === t[0] ? t.slice(1, -1) : t;
};
const stripComment = (line: string): string => line.replace(/\s+#.*$/, '').replace(/^\s*#.*$/, '');

/**
 * The `uses:` steps of one job with their `with:` scalars. Like Theme D's reader, not a YAML parser: it walks
 * indentation and skips what it does not recognise. A local action (`./…`) or a Docker one (`docker://…`) is left out.
 */
export function jobSetupUses(text: string, jobId: string): SetupUse[] {
  const lines = text.split(/\r?\n/).map(stripComment).filter((l) => l.trim() !== '');
  const jobsAt = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  if (jobsAt < 0) return [];
  let jobIndent = -1;
  let start = -1;
  for (let i = jobsAt + 1; i < lines.length; i++) {
    const ind = indentOf(lines[i]!);
    if (ind === 0) break;
    if (jobIndent < 0) jobIndent = ind;
    if (ind === jobIndent && unquote(lines[i]!.trim().replace(/:\s*$/, '')) === jobId) {
      start = i + 1;
      break;
    }
  }
  if (start < 0) return [];
  const body: string[] = [];
  for (let i = start; i < lines.length && indentOf(lines[i]!) > jobIndent; i++) body.push(lines[i]!);

  const uses: SetupUse[] = [];
  let cur: SetupUse | null = null;
  let stepIndent = -1;
  let withIndent = -1;
  for (const line of body) {
    const t = line.trim();
    const ind = indentOf(line);
    if (t.startsWith('- ')) {
      stepIndent = ind;
      cur = null;
      withIndent = -1;
    }
    const keyText = t.startsWith('- ') ? t.slice(2).trim() : t;
    const m = /^uses:\s*(\S+)/.exec(keyText);
    if (m && ind <= stepIndent + 2) {
      const [action, ref = ''] = unquote(m[1]!).split('@') as [string, string?];
      if (!action.startsWith('./') && !action.startsWith('docker://')) {
        cur = { action: action.split('/').slice(0, 2).join('/').toLowerCase(), ref, with: {} };
        uses.push(cur);
      }
      continue;
    }
    if (/^with:\s*$/.test(keyText)) {
      withIndent = ind;
      continue;
    }
    if (cur && withIndent >= 0 && ind > withIndent) {
      const kv = /^([\w-]+):\s*(.*)$/.exec(t);
      if (kv && kv[2] !== '') cur.with[kv[1]!] = unquote(kv[2]!);
    } else if (ind <= withIndent) withIndent = -1;
  }
  return uses;
}

/** What the account can use now: proto-installed versions per tool, Homebrew formulas, and whether Xcode is selected. */
export type HostToolInventory = { proto: Readonly<Record<string, readonly string[]>>; brew: readonly string[]; xcode: boolean };

export type HostToolFinding = {
  kind: 'host-missing-tool';
  job: string;
  action: string;
  tool: string;
  /** The version the job asked for; `null` when it reads it from a file or asks for none. */
  version: string | null;
  message: string;
  /** What an administrator runs to fix it, or `null` when it is a manual install (Xcode). */
  fix: string | null;
};

/** `24` matches `24.22.2`, `3.12` matches `3.12.4`; `lts/*`, `latest`, `stable`, `x` and empty match any installed version. */
export function versionSatisfied(requested: string | null, installed: readonly string[]): boolean {
  if (installed.length === 0) return false;
  const r = (requested ?? '').trim().replace(/^v/, '').replace(/\.x$/, '');
  if (r === '' || /^(lts\/.*|latest|stable|node|x|\*)$/i.test(r)) return true;
  return installed.some((v) => {
    const iv = v.replace(/^v/, '');
    return iv === r || iv.startsWith(`${r}.`);
  });
}

/** A literal version input (a file input such as `node-version-file` gives none). */
function requestedVersion(spec: SetupActionSpec, w: Record<string, string>): string | null {
  for (const input of spec.versionInputs) {
    if (input.endsWith('-file')) continue;
    const v = w[input];
    if (v !== undefined && !v.includes('${{')) return v;
  }
  return null;
}

export function hostToolchainFindings(input: { job: string; uses: readonly SetupUse[]; inventory: HostToolInventory; protoHome: string }): HostToolFinding[] {
  const findings: HostToolFinding[] = [];
  for (const use of input.uses) {
    const spec = HOST_SETUP_ACTIONS[use.action];
    if (!spec) continue;
    const version = requestedVersion(spec, use.with);
    const base = { kind: 'host-missing-tool' as const, job: input.job, action: use.action, tool: spec.tool, version };
    if (spec.provider === 'manual') {
      if (!input.inventory.xcode)
        findings.push({ ...base, message: `${use.action} needs Xcode, which is not installed or selected on this Mac.`, fix: null });
      continue;
    }
    if (spec.provider === 'brew') {
      if (!input.inventory.brew.includes(spec.formula!))
        findings.push({ ...base, message: `${use.action} needs ${spec.formula} from Homebrew, which is not installed.`, fix: `brew install ${spec.formula}` });
      continue;
    }
    if (spec.tool === 'proto') {
      if (Object.keys(input.inventory.proto).length === 0)
        findings.push({ ...base, message: 'The host toolchain has no proto tools installed yet.', fix: hostProtoInstallCommand(input.protoHome, 'node', 'lts') });
      continue;
    }
    const installed = input.inventory.proto[spec.tool] ?? [];
    if (!versionSatisfied(version, installed)) {
      const want = version ?? 'a version';
      findings.push({
        ...base,
        message: `${use.action} asks for ${spec.tool} ${want}; the host toolchain has ${installed.length > 0 ? installed.join(', ') : 'none'} and a job cannot install one.`,
        fix: hostProtoInstallCommand(input.protoHome, spec.tool, version ?? 'latest'),
      });
    }
  }
  return findings;
}

/** Installs a tool into the shared, root-owned toolchain (Homebrew's `proto`, run as root against that PROTO_HOME). */
export function hostProtoInstallCommand(protoHome: string, tool: string, version: string): string {
  if (!/^[a-z0-9-]+$/.test(tool) || !/^[A-Za-z0-9.*/_-]+$/.test(version)) throw new Error('Invalid tool or version.');
  return `sudo env PROTO_HOME=${shq(protoHome)} /opt/homebrew/bin/proto install ${tool} ${shq(version)}`;
}

/**
 * Links every proto-installed node into a GitHub-style tool cache (`node/<version>/<arch>` plus the `<arch>.complete`
 * marker `@actions/tool-cache` checks), so `actions/setup-node` with that version takes it and downloads nothing.
 */
export function hostToolCacheLinkCommands(input: { protoHome: string; toolCache: string; nodeVersions: readonly string[]; arch?: 'arm64' | 'x64' }): string[] {
  const arch = input.arch ?? 'arm64';
  const out: string[] = [];
  for (const v of input.nodeVersions) {
    if (!/^\d+\.\d+\.\d+$/.test(v)) continue;
    const dir = `${input.toolCache}/node/${v}`;
    out.push(`sudo mkdir -p ${shq(dir)}`);
    out.push(`sudo ln -sfn ${shq(`${input.protoHome}/tools/node/${v}`)} ${shq(`${dir}/${arch}`)}`);
    out.push(`sudo touch ${shq(`${dir}/${arch}.complete`)}`);
  }
  return out;
}
