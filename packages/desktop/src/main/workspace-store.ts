import { createHash, randomUUID } from 'node:crypto';
import { watch, type FSWatcher } from 'node:fs';
import { lstat, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';

import { parse as parseJsonc, printParseErrorCode, type ParseError } from 'jsonc-parser';
import {
  WORKSPACE_FILE_EXTENSION,
  WORKSPACE_ICON_EXTENSIONS,
  WorkspaceFileSchema,
  failure,
  ok,
  resolveMemberPath,
  toStoredPath,
  type GitOpResult,
  type WorkspaceDescriptor,
  type WorkspaceFile,
  type WorkspaceMember,
} from '@midnite/studio-shared';

/**
 * Main-process store for VS Code-compatible `.code-workspace` files (Phase 155 Theme A).
 *
 * Keeps zero `electron` imports (all host capabilities — repo registry, Trash,
 * broadcast — are injected) so every behaviour is testable against temp dirs
 * under bare Vitest.
 *
 * Design invariants:
 * - `workspaces.json` in `userData` stores only `{ version: 1, paths: string[] }`.
 * - A `.code-workspace` file is never rewritten on read/open; comments survive until
 *   Studio actually mutates the file.
 * - Writes preserve all unknown top-level keys (`settings`, `extensions`, `launch`, ...)
 *   verbatim, format with 2-space JSON + trailing newline, assign `midnite.id` on first
 *   write when absent, and land atomically via temp file + rename.
 * - Missing or malformed files stay tracked and come back as descriptors with `error`.
 * - Directory watchers (`fs.watch`, 250 ms debounce) suppress Studio's own writes by
 *   comparing SHA-256 content hashes.
 */

const WORKSPACES_INDEX_FILE = 'workspaces.json';
const DEFAULT_DEBOUNCE_MS = 250;
const ALLOWED_ICON_EXTS = new Set<string>(WORKSPACE_ICON_EXTENSIONS);

export type WorkspaceRepoEntry = {
  id: string;
  path: string;
};

export type WorkspaceOpenRepoResult =
  | { ok: true; repo: WorkspaceRepoEntry }
  | { ok: false; message: string };

export type WorkspaceStoreDeps = {
  userDataDir: string;
  repoEntries: () => readonly WorkspaceRepoEntry[];
  getRepo: (repoId: string) => WorkspaceRepoEntry | undefined;
  openRepo: (path: string) => Promise<WorkspaceOpenRepoResult>;
  onReposChanged?: () => Promise<void> | void;
  trashItem: (filePath: string) => Promise<void>;
  onChanged?: (workspaces: WorkspaceDescriptor[]) => void;
  debounceMs?: number;
  log?: { warn: (message: string) => void };
};

export type WorkspaceStore = {
  load: () => Promise<WorkspaceDescriptor[]>;
  list: () => Promise<GitOpResult<WorkspaceDescriptor[]>>;
  getById: (id: string) => WorkspaceDescriptor | undefined;
  create: (req: { folderPath: string; name: string }) => Promise<GitOpResult<WorkspaceDescriptor>>;
  open: (filePath: string) => Promise<GitOpResult<WorkspaceDescriptor>>;
  forget: (id: string) => Promise<GitOpResult>;
  delete: (id: string) => Promise<GitOpResult>;
  rename: (req: { id: string; name: string }) => Promise<GitOpResult<WorkspaceDescriptor>>;
  setMeta: (req: {
    id: string;
    icon?: string | null;
    color?: string | null;
  }) => Promise<GitOpResult<WorkspaceDescriptor>>;
  addRepo: (req: { id: string; repoId: string }) => Promise<GitOpResult<WorkspaceDescriptor>>;
  removeRepo: (req: { id: string; repoId: string }) => Promise<GitOpResult<WorkspaceDescriptor>>;
  applyPickedIcon: (id: string, pickedFilePath: string) => Promise<GitOpResult<WorkspaceDescriptor>>;
  dispose: () => void;
};

type StoredIndex = { version: 1; paths: string[] };

type DirWatchEntry = {
  watcher: FSWatcher;
  /** Map from file basename to full absolute path. */
  files: Map<string, string>;
  timer: ReturnType<typeof setTimeout> | null;
};

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Stable RFC 4122 UUID derived from `filePath`, used for files that do not yet
 * have a `midnite.id` (e.g. VS Code files before first write, or malformed files).
 */
export function deterministicWorkspaceId(filePath: string): string {
  const hex = createHash('sha256').update(`midnite-workspace:${filePath}`).digest('hex');
  const p1 = hex.slice(0, 8);
  const p2 = hex.slice(8, 12);
  const p3 = `5${hex.slice(13, 16)}`;
  const variantNibble = ((parseInt(hex.slice(16, 17), 16) & 0x3) | 0x8).toString(16);
  const p4 = `${variantNibble}${hex.slice(17, 20)}`;
  const p5 = hex.slice(20, 32);
  return `${p1}-${p2}-${p3}-${p4}-${p5}`;
}

function workspaceNameFromPath(filePath: string): string {
  const base = basename(filePath);
  if (base.toLowerCase().endsWith(WORKSPACE_FILE_EXTENSION)) {
    return base.slice(0, -WORKSPACE_FILE_EXTENSION.length);
  }
  return base;
}

function sanitizeWorkspaceStem(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.toLowerCase().endsWith(WORKSPACE_FILE_EXTENSION)) {
    return trimmed.slice(0, -WORKSPACE_FILE_EXTENSION.length);
  }
  return trimmed;
}

function describeError(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function isEnoent(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'ENOENT'
  );
}

function parseIndex(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return [];
  const paths = (value as { paths?: unknown }).paths;
  if (!Array.isArray(paths)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of paths) {
    if (typeof p !== 'string' || p.length === 0) continue;
    const abs = resolve(p);
    if (!seen.has(abs)) {
      seen.add(abs);
      out.push(abs);
    }
  }
  return out;
}

function parseWorkspaceJsonc(
  text: string,
): { ok: true; file: WorkspaceFile } | { ok: false; error: string } {
  const errors: ParseError[] = [];
  const raw: unknown = parseJsonc(text, errors, {
    allowTrailingComma: true,
    disallowComments: false,
  });
  if (errors.length > 0) {
    const first = errors[0]!;
    return {
      ok: false,
      error: `Invalid JSONC (${printParseErrorCode(first.error)} at offset ${first.offset})`,
    };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'Workspace file must contain a JSON object' };
  }
  const validated = WorkspaceFileSchema.safeParse(raw);
  if (!validated.success) {
    const issue = validated.error.issues[0];
    const loc = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    return {
      ok: false,
      error: `Invalid workspace file (${loc}${issue?.message ?? 'schema mismatch'})`,
    };
  }
  return { ok: true, file: validated.data };
}

async function writeFileAtomic(targetPath: string, content: string): Promise<void> {
  const dir = dirname(targetPath);
  const tmpPath = join(
    dir,
    `.${basename(targetPath)}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`,
  );
  try {
    await writeFile(tmpPath, content, 'utf8');
    await rename(tmpPath, targetPath);
  } catch (err) {
    await unlink(tmpPath).catch(() => undefined);
    throw err;
  }
}

function isInsideOrEqualPosix(root: string, candidate: string): boolean {
  const normRoot = resolveMemberPath('/', root);
  const normCand = resolveMemberPath('/', candidate);
  if (normRoot === normCand) return true;
  if (normRoot === '/') return normCand.startsWith('/');
  return normCand.startsWith(`${normRoot}/`);
}

function makeErrorDescriptor(filePath: string, error: string): WorkspaceDescriptor {
  return {
    id: deterministicWorkspaceId(filePath),
    name: workspaceNameFromPath(filePath),
    filePath,
    folderPath: dirname(filePath),
    members: [],
    icon: null,
    color: null,
    error,
  };
}

export function createWorkspaceStore(deps: WorkspaceStoreDeps): WorkspaceStore {
  const indexPath = join(deps.userDataDir, WORKSPACES_INDEX_FILE);
  const debounceMs = deps.debounceMs ?? DEFAULT_DEBOUNCE_MS;

  let loaded = false;
  let disposed = false;
  let trackedPaths: string[] = [];
  const descriptorsByPath = new Map<string, WorkspaceDescriptor>();
  /** Content hash of the last observed disk state (`null` means unreadable/missing). */
  const lastSeenHashes = new Map<string, string | null>();
  /** Content hash of the last write Studio itself performed for a file. */
  const ownWriteHashes = new Map<string, string>();
  const dirWatchers = new Map<string, DirWatchEntry>();

  let chain: Promise<unknown> = Promise.resolve();
  const withLock = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(fn, fn);
    chain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  const snapshot = (): WorkspaceDescriptor[] =>
    trackedPaths
      .map((p) => descriptorsByPath.get(p))
      .filter((d): d is WorkspaceDescriptor => d !== undefined);

  const emitChanged = (): void => {
    if (disposed) return;
    deps.onChanged?.(snapshot());
  };

  const findById = (id: string): { filePath: string; descriptor: WorkspaceDescriptor } | null => {
    for (const filePath of trackedPaths) {
      const descriptor = descriptorsByPath.get(filePath);
      if (descriptor?.id === id) return { filePath, descriptor };
    }
    return null;
  };

  const loadIndex = async (): Promise<string[]> => {
    try {
      const raw = await readFile(indexPath, 'utf8');
      return parseIndex(JSON.parse(raw));
    } catch {
      return [];
    }
  };

  const saveIndex = async (): Promise<void> => {
    const state: StoredIndex = { version: 1, paths: [...trackedPaths] };
    try {
      await writeFileAtomic(indexPath, `${JSON.stringify(state, null, 2)}\n`);
    } catch (err) {
      deps.log?.warn(`workspaces: could not save ${WORKSPACES_INDEX_FILE}: ${describeError(err)}`);
    }
  };

  const resolveMembers = async (
    folderPath: string,
    file: WorkspaceFile,
  ): Promise<{ members: WorkspaceMember[]; openedAnyRepo: boolean }> => {
    const known = new Map<string, string>();
    for (const entry of deps.repoEntries()) {
      known.set(resolveMemberPath('/', entry.path), entry.id);
    }

    let openedAnyRepo = false;
    const members: WorkspaceMember[] = [];

    for (const folder of file.folders) {
      const absPath = resolveMemberPath(folderPath, folder.path);
      const existingId = known.get(absPath);
      if (existingId !== undefined) {
        members.push({ path: absPath, repoId: existingId, missing: false });
        continue;
      }

      const opened = await deps.openRepo(absPath);
      if (opened.ok) {
        known.set(resolveMemberPath('/', opened.repo.path), opened.repo.id);
        known.set(absPath, opened.repo.id);
        openedAnyRepo = true;
        members.push({ path: absPath, repoId: opened.repo.id, missing: false });
      } else {
        members.push({ path: absPath, repoId: null, missing: true });
      }
    }

    return { members, openedAnyRepo };
  };

  const loadSingleFile = async (
    filePath: string,
  ): Promise<{ descriptor: WorkspaceDescriptor; openedAnyRepo: boolean }> => {
    let text: string;
    try {
      text = await readFile(filePath, 'utf8');
    } catch (err) {
      lastSeenHashes.set(filePath, null);
      const message = isEnoent(err)
        ? 'Workspace file not found on disk'
        : `Could not read workspace file: ${describeError(err)}`;
      const descriptor = makeErrorDescriptor(filePath, message);
      descriptorsByPath.set(filePath, descriptor);
      return { descriptor, openedAnyRepo: false };
    }

    lastSeenHashes.set(filePath, sha256(text));
    const parsed = parseWorkspaceJsonc(text);
    if (!parsed.ok) {
      const descriptor = makeErrorDescriptor(filePath, parsed.error);
      descriptorsByPath.set(filePath, descriptor);
      return { descriptor, openedAnyRepo: false };
    }

    const folderPath = dirname(filePath);
    const { members, openedAnyRepo } = await resolveMembers(folderPath, parsed.file);
    const icon = parsed.file.midnite?.icon
      ? resolveMemberPath(folderPath, parsed.file.midnite.icon)
      : null;

    const descriptor: WorkspaceDescriptor = {
      id: parsed.file.midnite?.id ?? deterministicWorkspaceId(filePath),
      name: workspaceNameFromPath(filePath),
      filePath,
      folderPath,
      members,
      icon,
      color: parsed.file.midnite?.color ?? null,
    };
    descriptorsByPath.set(filePath, descriptor);
    return { descriptor, openedAnyRepo };
  };

  const writeWorkspaceDoc = async (filePath: string, doc: WorkspaceFile): Promise<void> => {
    const serialized = `${JSON.stringify(doc, null, 2)}\n`;
    const hash = sha256(serialized);
    const prevOwn = ownWriteHashes.get(filePath);
    const prevSeen = lastSeenHashes.get(filePath);

    ownWriteHashes.set(filePath, hash);
    lastSeenHashes.set(filePath, hash);
    try {
      await writeFileAtomic(filePath, serialized);
    } catch (err) {
      if (prevOwn === undefined) ownWriteHashes.delete(filePath);
      else ownWriteHashes.set(filePath, prevOwn);
      if (prevSeen === undefined) lastSeenHashes.delete(filePath);
      else lastSeenHashes.set(filePath, prevSeen);
      throw err;
    }
  };

  const validateIconPath = async (
    descriptor: WorkspaceDescriptor,
    rawIconPath: string,
  ): Promise<GitOpResult<{ storedPath: string; resolvedPath: string }>> => {
    const candidateAbs = resolveMemberPath(descriptor.folderPath, rawIconPath);
    const ext = extname(candidateAbs).slice(1).toLowerCase();
    if (!ALLOWED_ICON_EXTS.has(ext)) {
      return failure('Icon must be a PNG, JPG, SVG, ICO, or WebP image.');
    }

    let realIcon: string;
    try {
      realIcon = await realpath(candidateAbs);
      const info = await stat(realIcon);
      if (!info.isFile()) {
        return failure('Icon must be a regular image file.');
      }
    } catch {
      return failure('Icon file does not exist or cannot be read.');
    }

    const allowedRoots: string[] = [];
    const realFolder = await realpath(descriptor.folderPath).catch(() => descriptor.folderPath);
    allowedRoots.push(realFolder);
    for (const member of descriptor.members) {
      const realMember = await realpath(member.path).catch(() => null);
      if (realMember) allowedRoots.push(realMember);
    }

    const inside = allowedRoots.some((root) => isInsideOrEqualPosix(root, realIcon));
    if (!inside) {
      return failure('Icon must be inside the workspace folder or one of its member folders.');
    }

    return ok({
      storedPath: toStoredPath(realFolder, realIcon),
      resolvedPath: resolveMemberPath(descriptor.folderPath, toStoredPath(realFolder, realIcon)),
    });
  };

  const handleDirectoryChange = async (dir: string): Promise<void> => {
    await withLock(async () => {
      if (disposed) return;
      const entry = dirWatchers.get(dir);
      if (!entry) return;

      let anyChanged = false;
      let openedAnyRepo = false;

      for (const filePath of entry.files.values()) {
        let text: string | null = null;
        try {
          text = await readFile(filePath, 'utf8');
        } catch {
          text = null;
        }
        const hash = text === null ? null : sha256(text);
        if (hash !== null && hash === ownWriteHashes.get(filePath)) {
          lastSeenHashes.set(filePath, hash);
          continue;
        }
        if (hash === lastSeenHashes.get(filePath)) {
          continue;
        }

        ownWriteHashes.delete(filePath);
        const result = await loadSingleFile(filePath);
        if (result.openedAnyRepo) openedAnyRepo = true;
        anyChanged = true;
      }

      if (openedAnyRepo) {
        await deps.onReposChanged?.();
      }
      if (anyChanged) {
        emitChanged();
      }
    });
  };

  const reconcileWatchers = (): void => {
    if (disposed) return;

    const desiredByDir = new Map<string, Map<string, string>>();
    for (const filePath of trackedPaths) {
      const dir = dirname(filePath);
      let files = desiredByDir.get(dir);
      if (!files) {
        files = new Map();
        desiredByDir.set(dir, files);
      }
      files.set(basename(filePath), filePath);
    }

    // Tear down watchers for directories with no remaining tracked workspaces.
    for (const [dir, entry] of dirWatchers) {
      const nextFiles = desiredByDir.get(dir);
      if (!nextFiles) {
        if (entry.timer) clearTimeout(entry.timer);
        entry.watcher.close();
        dirWatchers.delete(dir);
      } else {
        entry.files = nextFiles;
      }
    }

    // Start watchers for newly referenced directories.
    for (const [dir, files] of desiredByDir) {
      if (dirWatchers.has(dir)) continue;
      try {
        const entry: DirWatchEntry = {
          watcher: null as unknown as FSWatcher,
          files,
          timer: null,
        };
        const watcher = watch(dir, (_eventType, filename) => {
          if (disposed) return;
          const name =
            typeof filename === 'string'
              ? filename
              : filename
                ? (filename as Buffer).toString('utf8')
                : null;
          if (name !== null && !entry.files.has(name)) return;
          if (entry.timer) clearTimeout(entry.timer);
          entry.timer = setTimeout(() => {
            entry.timer = null;
            void handleDirectoryChange(dir);
          }, debounceMs);
        });
        watcher.on('error', (err) => {
          deps.log?.warn(`workspaces: watcher error for ${dir}: ${describeError(err)}`);
          if (entry.timer) clearTimeout(entry.timer);
          watcher.close();
          dirWatchers.delete(dir);
        });
        entry.watcher = watcher;
        dirWatchers.set(dir, entry);
      } catch (err) {
        // Directory missing or unreadable — descriptor already records the file error.
        deps.log?.warn(`workspaces: could not watch ${dir}: ${describeError(err)}`);
      }
    }
  };

  const ensureLoadedUnlocked = async (): Promise<WorkspaceDescriptor[]> => {
    if (loaded) return snapshot();
    loaded = true;
    trackedPaths = await loadIndex();
    let openedAnyRepo = false;
    for (const filePath of trackedPaths) {
      const res = await loadSingleFile(filePath);
      if (res.openedAnyRepo) openedAnyRepo = true;
    }
    reconcileWatchers();
    if (openedAnyRepo) {
      await deps.onReposChanged?.();
    }
    return snapshot();
  };

  const readEditableFile = async (
    filePath: string,
  ): Promise<GitOpResult<WorkspaceFile>> => {
    let text: string;
    try {
      text = await readFile(filePath, 'utf8');
    } catch (err) {
      return failure(
        isEnoent(err)
          ? 'Workspace file no longer exists on disk.'
          : `Could not read workspace file: ${describeError(err)}`,
      );
    }
    const parsed = parseWorkspaceJsonc(text);
    if (!parsed.ok) return failure(parsed.error);
    return ok(parsed.file);
  };

  return {
    load: () => withLock(ensureLoadedUnlocked),

    list: () =>
      withLock(async () => {
        const list = await ensureLoadedUnlocked();
        return ok(list);
      }),

    getById: (id) => findById(id)?.descriptor,

    create: ({ folderPath, name }) =>
      withLock(async () => {
        await ensureLoadedUnlocked();
        const absFolder = resolve(folderPath);
        try {
          const info = await stat(absFolder);
          if (!info.isDirectory()) {
            return failure('Workspace folder must be an existing directory.');
          }
        } catch {
          return failure('Workspace folder does not exist.');
        }

        const stem = sanitizeWorkspaceStem(name);
        if (!stem) return failure('Workspace name cannot be empty.');
        const filePath = join(absFolder, `${stem}${WORKSPACE_FILE_EXTENSION}`);

        const exists = await lstat(filePath).then(
          () => true,
          () => false,
        );
        if (exists) {
          return failure(`A workspace file already exists at "${filePath}".`);
        }

        const doc: WorkspaceFile = {
          folders: [],
          midnite: { id: randomUUID() },
        };
        try {
          await writeWorkspaceDoc(filePath, doc);
        } catch (err) {
          return failure(`Could not write workspace file: ${describeError(err)}`);
        }

        if (!trackedPaths.includes(filePath)) {
          trackedPaths.push(filePath);
          await saveIndex();
        }
        const { descriptor } = await loadSingleFile(filePath);
        reconcileWatchers();
        emitChanged();
        return ok(descriptor);
      }),

    open: (rawFilePath) =>
      withLock(async () => {
        await ensureLoadedUnlocked();
        const filePath = resolve(rawFilePath);
        let text: string;
        try {
          const info = await stat(filePath);
          if (!info.isFile()) {
            return failure('Workspace path must point to a file.');
          }
          text = await readFile(filePath, 'utf8');
        } catch (err) {
          return failure(
            isEnoent(err)
              ? 'Workspace file does not exist.'
              : `Could not read workspace file: ${describeError(err)}`,
          );
        }

        const parsed = parseWorkspaceJsonc(text);
        if (!parsed.ok) return failure(parsed.error);

        const isNew = !trackedPaths.includes(filePath);
        if (isNew) {
          trackedPaths.push(filePath);
          await saveIndex();
        }

        const { descriptor, openedAnyRepo } = await loadSingleFile(filePath);
        reconcileWatchers();
        if (openedAnyRepo) {
          await deps.onReposChanged?.();
        }
        if (isNew) {
          emitChanged();
        }
        return ok(descriptor);
      }),

    forget: (id) =>
      withLock(async () => {
        await ensureLoadedUnlocked();
        const found = findById(id);
        if (!found) return failure('Workspace not found.');

        trackedPaths = trackedPaths.filter((p) => p !== found.filePath);
        descriptorsByPath.delete(found.filePath);
        lastSeenHashes.delete(found.filePath);
        ownWriteHashes.delete(found.filePath);
        await saveIndex();
        reconcileWatchers();
        emitChanged();
        return ok();
      }),

    delete: (id) =>
      withLock(async () => {
        await ensureLoadedUnlocked();
        const found = findById(id);
        if (!found) return failure('Workspace not found.');

        const exists = await lstat(found.filePath).then(
          () => true,
          () => false,
        );
        if (exists) {
          try {
            await deps.trashItem(found.filePath);
          } catch (err) {
            return failure(`Could not move workspace file to Trash: ${describeError(err)}`);
          }
        }

        trackedPaths = trackedPaths.filter((p) => p !== found.filePath);
        descriptorsByPath.delete(found.filePath);
        lastSeenHashes.delete(found.filePath);
        ownWriteHashes.delete(found.filePath);
        await saveIndex();
        reconcileWatchers();
        emitChanged();
        return ok();
      }),

    rename: ({ id, name }) =>
      withLock(async () => {
        await ensureLoadedUnlocked();
        const found = findById(id);
        if (!found) return failure('Workspace not found.');

        const stem = sanitizeWorkspaceStem(name);
        if (!stem) return failure('Workspace name cannot be empty.');
        const nextPath = join(dirname(found.filePath), `${stem}${WORKSPACE_FILE_EXTENSION}`);
        if (nextPath === found.filePath) {
          return ok(found.descriptor);
        }

        const sameInsensitive = nextPath.toLowerCase() === found.filePath.toLowerCase();
        if (!sameInsensitive) {
          const exists = await lstat(nextPath).then(
            () => true,
            () => false,
          );
          if (exists) {
            return failure(`A workspace file already exists at "${nextPath}".`);
          }
        }

        try {
          await rename(found.filePath, nextPath);
        } catch (err) {
          return failure(`Could not rename workspace file: ${describeError(err)}`);
        }

        const prevSeen = lastSeenHashes.get(found.filePath);
        const prevOwn = ownWriteHashes.get(found.filePath);
        trackedPaths = trackedPaths.map((p) => (p === found.filePath ? nextPath : p));
        descriptorsByPath.delete(found.filePath);
        lastSeenHashes.delete(found.filePath);
        ownWriteHashes.delete(found.filePath);
        if (prevSeen !== undefined) lastSeenHashes.set(nextPath, prevSeen);
        if (prevOwn !== undefined) ownWriteHashes.set(nextPath, prevOwn);

        await saveIndex();
        const { descriptor } = await loadSingleFile(nextPath);
        reconcileWatchers();
        emitChanged();
        return ok(descriptor);
      }),

    setMeta: ({ id, icon, color }) =>
      withLock(async () => {
        await ensureLoadedUnlocked();
        const found = findById(id);
        if (!found) return failure('Workspace not found.');

        const editable = await readEditableFile(found.filePath);
        if (!editable.ok) return editable;

        const file = editable.value;
        const prevMeta = file.midnite;
        const nextMeta: NonNullable<WorkspaceFile['midnite']> = {
          ...(prevMeta ?? {}),
          id: prevMeta?.id ?? found.descriptor.id,
        };

        let changed = false;

        if (color !== undefined) {
          const nextColor = color === null || color === '' ? undefined : color;
          if (nextColor !== prevMeta?.color) {
            changed = true;
            if (nextColor === undefined) delete nextMeta.color;
            else nextMeta.color = nextColor;
          }
        }

        if (icon !== undefined) {
          if (icon === null || icon === '') {
            if (prevMeta?.icon !== undefined) {
              changed = true;
              delete nextMeta.icon;
            }
          } else {
            const validated = await validateIconPath(found.descriptor, icon);
            if (!validated.ok) return validated;
            if (validated.value.storedPath !== prevMeta?.icon) {
              changed = true;
              nextMeta.icon = validated.value.storedPath;
            }
          }
        }

        if (!changed) {
          return ok(found.descriptor);
        }

        const nextDoc: WorkspaceFile = { ...file, midnite: nextMeta };
        try {
          await writeWorkspaceDoc(found.filePath, nextDoc);
        } catch (err) {
          return failure(`Could not write workspace file: ${describeError(err)}`);
        }

        const { descriptor } = await loadSingleFile(found.filePath);
        emitChanged();
        return ok(descriptor);
      }),

    addRepo: ({ id, repoId }) =>
      withLock(async () => {
        await ensureLoadedUnlocked();
        const found = findById(id);
        if (!found) return failure('Workspace not found.');

        const repo = deps.getRepo(repoId);
        if (!repo) return failure('Repository not found.');

        const editable = await readEditableFile(found.filePath);
        if (!editable.ok) return editable;

        const file = editable.value;
        const folderPath = found.descriptor.folderPath;
        const repoAbs = resolveMemberPath(folderPath, repo.path);
        const alreadyPresent = file.folders.some(
          (f) => resolveMemberPath(folderPath, f.path) === repoAbs,
        );
        if (alreadyPresent) {
          return ok(found.descriptor);
        }

        const stored = toStoredPath(folderPath, repoAbs);
        const nextDoc: WorkspaceFile = {
          ...file,
          folders: [...file.folders, { path: stored }],
          midnite: {
            ...(file.midnite ?? {}),
            id: file.midnite?.id ?? found.descriptor.id,
          },
        };
        try {
          await writeWorkspaceDoc(found.filePath, nextDoc);
        } catch (err) {
          return failure(`Could not write workspace file: ${describeError(err)}`);
        }

        const { descriptor, openedAnyRepo } = await loadSingleFile(found.filePath);
        if (openedAnyRepo) {
          await deps.onReposChanged?.();
        }
        emitChanged();
        return ok(descriptor);
      }),

    removeRepo: ({ id, repoId }) =>
      withLock(async () => {
        await ensureLoadedUnlocked();
        const found = findById(id);
        if (!found) return failure('Workspace not found.');

        const targetPath =
          deps.getRepo(repoId)?.path ??
          found.descriptor.members.find((m) => m.repoId === repoId)?.path;
        if (!targetPath) return failure('Repository not found.');

        const editable = await readEditableFile(found.filePath);
        if (!editable.ok) return editable;

        const file = editable.value;
        const folderPath = found.descriptor.folderPath;
        const targetAbs = resolveMemberPath(folderPath, targetPath);
        const nextFolders = file.folders.filter(
          (f) => resolveMemberPath(folderPath, f.path) !== targetAbs,
        );
        if (nextFolders.length === file.folders.length) {
          return ok(found.descriptor);
        }

        const nextDoc: WorkspaceFile = {
          ...file,
          folders: nextFolders,
          midnite: {
            ...(file.midnite ?? {}),
            id: file.midnite?.id ?? found.descriptor.id,
          },
        };
        try {
          await writeWorkspaceDoc(found.filePath, nextDoc);
        } catch (err) {
          return failure(`Could not write workspace file: ${describeError(err)}`);
        }

        const { descriptor } = await loadSingleFile(found.filePath);
        emitChanged();
        return ok(descriptor);
      }),

    applyPickedIcon: (id, pickedFilePath) =>
      withLock(async () => {
        await ensureLoadedUnlocked();
        const found = findById(id);
        if (!found) return failure('Workspace not found.');

        const validated = await validateIconPath(found.descriptor, pickedFilePath);
        if (!validated.ok) return validated;

        const editable = await readEditableFile(found.filePath);
        if (!editable.ok) return editable;

        const file = editable.value;
        if (file.midnite?.icon === validated.value.storedPath) {
          return ok(found.descriptor);
        }

        const nextDoc: WorkspaceFile = {
          ...file,
          midnite: {
            ...(file.midnite ?? {}),
            id: file.midnite?.id ?? found.descriptor.id,
            icon: validated.value.storedPath,
          },
        };
        try {
          await writeWorkspaceDoc(found.filePath, nextDoc);
        } catch (err) {
          return failure(`Could not write workspace file: ${describeError(err)}`);
        }

        const { descriptor } = await loadSingleFile(found.filePath);
        emitChanged();
        return ok(descriptor);
      }),

    dispose: () => {
      disposed = true;
      for (const entry of dirWatchers.values()) {
        if (entry.timer) clearTimeout(entry.timer);
        entry.watcher.close();
      }
      dirWatchers.clear();
    },
  };
}
