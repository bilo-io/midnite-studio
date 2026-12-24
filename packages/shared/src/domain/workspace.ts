import { z } from 'zod';

/**
 * VS Code-compatible `.code-workspace` file format (Phase 155 Theme A).
 *
 * Unknown top-level keys (`settings`, `extensions`, `launch`, ...) survive
 * untouched via `.passthrough()` so Studio can open and edit any VS Code
 * workspace file without losing user configuration it does not interpret.
 */

export const WORKSPACE_FILE_EXTENSION = '.code-workspace' as const;

export const WORKSPACE_ICON_EXTENSIONS = ['png', 'jpg', 'jpeg', 'svg', 'ico', 'webp'] as const;

export const WorkspaceFolderSchema = z.object({
  path: z.string(),
  name: z.string().optional(),
});
export type WorkspaceFolder = z.infer<typeof WorkspaceFolderSchema>;

export const WorkspaceMidniteMetaSchema = z.object({
  id: z.string().uuid(),
  icon: z.string().optional(),
  color: z.string().optional(),
});
export type WorkspaceMidniteMeta = z.infer<typeof WorkspaceMidniteMetaSchema>;

export const WorkspaceFileSchema = z
  .object({
    folders: z.array(WorkspaceFolderSchema),
    midnite: WorkspaceMidniteMetaSchema.optional(),
  })
  .passthrough();
export type WorkspaceFile = z.infer<typeof WorkspaceFileSchema>;

export const WorkspaceMemberSchema = z.object({
  /** Absolute, normalised path with no trailing slash. */
  path: z.string(),
  /** Repo registry id when this member is an open git repository; null otherwise. */
  repoId: z.string().nullable(),
  /** True when the folder is missing or is not a git repository. */
  missing: z.boolean(),
});
export type WorkspaceMember = z.infer<typeof WorkspaceMemberSchema>;

export const WorkspaceDescriptorSchema = z.object({
  id: z.string(),
  /** File basename without `.code-workspace`. */
  name: z.string(),
  /** Absolute path to the `.code-workspace` file. */
  filePath: z.string(),
  /** `dirname(filePath)` — the folder containing the workspace file. */
  folderPath: z.string(),
  members: z.array(WorkspaceMemberSchema),
  /** Absolute, resolved path to the workspace icon image, or null. */
  icon: z.string().nullable(),
  /** Palette colour id (e.g. a workspace swatch id), or null. */
  color: z.string().nullable(),
  /** Set when the file is missing, unreadable, or fails JSONC/schema parsing. */
  error: z.string().nullable().optional(),
});
export type WorkspaceDescriptor = z.infer<typeof WorkspaceDescriptorSchema>;

/** Minimal workspace shape accepted by {@link workspaceForCwd}. */
export type WorkspaceCwdCandidate = {
  id: string;
  folderPath: string;
  members?: readonly { path: string }[];
  memberPaths?: readonly string[];
};

/**
 * Normalise a POSIX (or backslash-separated) path without touching `node:path`:
 * resolves `.` and `..`, collapses duplicate slashes, and strips trailing slashes
 * (keeping `'/'` for root).
 */
function normalizePosix(raw: string): string {
  const posix = raw.replaceAll('\\', '/');
  const isAbs = posix.startsWith('/');
  const parts = posix.split('/');
  const stack: string[] = [];

  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (stack.length > 0 && stack[stack.length - 1] !== '..') {
        stack.pop();
      } else if (!isAbs) {
        stack.push('..');
      }
    } else {
      stack.push(part);
    }
  }

  if (isAbs) {
    return stack.length === 0 ? '/' : `/${stack.join('/')}`;
  }
  return stack.length === 0 ? '.' : stack.join('/');
}

function posixDirname(p: string): string {
  const norm = normalizePosix(p);
  if (norm === '/') return '/';
  const idx = norm.lastIndexOf('/');
  if (idx <= 0) return idx === 0 ? '/' : '.';
  return norm.slice(0, idx);
}

function isPathInsideOrEqual(root: string, candidate: string): boolean {
  if (root === candidate) return true;
  if (root === '/') return candidate.startsWith('/');
  return candidate.startsWith(`${root}/`);
}

function relativePosix(from: string, to: string): string {
  if (from === to) return '.';
  const fromParts = from === '/' ? [] : from.slice(1).split('/');
  const toParts = to === '/' ? [] : to.slice(1).split('/');

  let common = 0;
  while (
    common < fromParts.length &&
    common < toParts.length &&
    fromParts[common] === toParts[common]
  ) {
    common += 1;
  }

  const ups = Array<string>(fromParts.length - common).fill('..');
  const downs = toParts.slice(common);
  const combined = [...ups, ...downs];
  return combined.length === 0 ? '.' : combined.join('/');
}

/**
 * Resolve a folder or icon path `p` relative to the workspace file's directory
 * `fileDir`. Returns a normalised absolute POSIX path with trailing slashes stripped.
 */
export function resolveMemberPath(fileDir: string, p: string): string {
  const pPosix = p.replaceAll('\\', '/');
  if (pPosix.startsWith('/')) {
    return normalizePosix(pPosix);
  }
  const dirPosix = fileDir.replaceAll('\\', '/');
  return normalizePosix(`${dirPosix}/${pPosix}`);
}

/**
 * Convert an absolute member path `abs` into the form stored in `.code-workspace`:
 * relative to `fileDir` (POSIX separators) when `abs` sits inside `dirname(fileDir)`,
 * and normalised absolute otherwise.
 */
export function toStoredPath(fileDir: string, abs: string): string {
  const normDir = normalizePosix(fileDir);
  const normAbs = normalizePosix(abs);
  const parent = posixDirname(normDir);
  if (!isPathInsideOrEqual(parent, normAbs)) {
    return normAbs;
  }
  return relativePosix(normDir, normAbs);
}

/**
 * Return the workspace id with the longest matching whole-segment path prefix
 * across every workspace's `folderPath` and member paths for `cwd`, or `null`.
 */
export function workspaceForCwd(
  workspaces: readonly WorkspaceCwdCandidate[],
  cwd: string,
): string | null {
  if (!cwd) return null;
  const normCwd = normalizePosix(cwd);

  let bestId: string | null = null;
  let bestLen = -1;

  for (const ws of workspaces) {
    const candidates: string[] = [];
    if (ws.folderPath) candidates.push(ws.folderPath);
    if (ws.members) {
      for (const m of ws.members) {
        if (m.path) candidates.push(m.path);
      }
    }
    if (ws.memberPaths) {
      for (const p of ws.memberPaths) {
        if (p) candidates.push(p);
      }
    }

    for (const raw of candidates) {
      const normRoot = normalizePosix(raw);
      if (isPathInsideOrEqual(normRoot, normCwd) && normRoot.length > bestLen) {
        bestLen = normRoot.length;
        bestId = ws.id;
      }
    }
  }

  return bestId;
}
