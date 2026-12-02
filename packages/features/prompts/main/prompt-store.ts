import { randomBytes } from 'node:crypto';
import { lstat, readdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  confineParent,
  ensureConfinedDirs,
  isSymlinkTarget,
  targetPath,
  writePrivateFile,
} from '@midnite/studio-runtime';
import {
  failure,
  ok,
  parsePromptTemplate,
  PROMPT_FILE_EXTENSION,
  PROMPT_LIMITS,
  promptTemplateFileName,
  PROMPTS_REPO_DIR,
  PromptTemplateIdSchema,
  type GitOpResult,
  type PromptTemplate,
  type PromptTemplateEntry,
  type PromptTemplateId,
  type PromptTemplateProblem,
  type PromptTemplateScope,
} from '@midnite/studio-shared';

/**
 * Prompt template storage (Phase 110 Theme A): one JSON file per template, named by its id.
 *
 * Two directories, two trust levels:
 *
 * - **User library** — a directory main chose under its own data (`userData/prompts`). Written
 *   atomically at 0600 through the runtime's private-file helpers.
 * - **Repository** — `<workdir>/.midnite/prompts/`. The checkout is not ours, so every path is
 *   confined to the workdir through the runtime's write jail: a `.midnite` or `prompts` that is a
 *   symlink out of the repository is refused, and so is a symlinked template file. The directory is
 *   created on the first save only; a repository without it lists as empty. These are plain file
 *   writes — no git runs — so they do not go through the git write queue.
 *
 * Nothing here throws to the caller: `list` reports unreadable files as problems beside the readable
 * ones, and `save`/`delete` answer the `GitOpResult` envelope.
 */
export type PromptStore = {
  list(repoId?: string): Promise<{ templates: PromptTemplateEntry[]; problems: PromptTemplateProblem[] }>;
  save(scope: PromptTemplateScope, repoId: string | undefined, template: PromptTemplate): Promise<GitOpResult<PromptTemplateEntry>>;
  delete(scope: PromptTemplateScope, repoId: string | undefined, id: PromptTemplateId): Promise<GitOpResult>;
};

export type PromptStoreOptions = {
  /** The user library's directory (absolute). Created on the first user-scoped save. */
  userDir: string;
  /** A repository's checkout, or `null` when the id is unknown. */
  workdir: (repoId: string) => Promise<string | null>;
  /** The clock the timestamps come from; injectable for tests. */
  now?: () => Date;
};

/** A template file larger than this is reported, not read. */
export const PROMPT_FILE_MAX_BYTES: number = PROMPT_LIMITS.fileBytes;

/** One directory the store reads and writes — the user library or one repository's. */
type Location =
  | { kind: 'user'; dir: string }
  | { kind: 'repo'; root: string };

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Bare JSON file names that could be templates (dot-files and temp files are skipped). */
const isTemplateFileName = (name: string): boolean => name.endsWith(PROMPT_FILE_EXTENSION) && !name.startsWith('.');

/** The real directory a location reads from, or `null` when it does not exist (or escapes the repo). */
async function readableDir(location: Location): Promise<string | null> {
  if (location.kind === 'user') return location.dir;
  // Confining a (hypothetical) file inside the prompts directory resolves the directory itself
  // through any symlink and refuses one that lands outside the checkout.
  const target = await confineParent(location.root, `${PROMPTS_REPO_DIR}/x${PROMPT_FILE_EXTENSION}`);
  return target ? target.dir : null;
}

async function readEntries(
  location: Location,
  scope: PromptTemplateScope,
): Promise<{ templates: PromptTemplateEntry[]; problems: PromptTemplateProblem[] }> {
  const templates: PromptTemplateEntry[] = [];
  const problems: PromptTemplateProblem[] = [];
  const dir = await readableDir(location);
  if (!dir) return { templates, problems };
  let names: string[];
  try {
    names = (await readdir(dir)).filter(isTemplateFileName).sort();
  } catch {
    return { templates, problems }; // no directory yet: nothing saved
  }
  for (const file of names) {
    const path = join(dir, file);
    try {
      const stat = await lstat(path);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        problems.push({ scope, file, message: 'not a regular file' });
        continue;
      }
      if (stat.size > PROMPT_FILE_MAX_BYTES) {
        problems.push({ scope, file, message: `larger than ${PROMPT_FILE_MAX_BYTES} bytes` });
        continue;
      }
      const parsed = parsePromptTemplate(JSON.parse(await readFile(path, 'utf8')));
      if (!parsed.ok) {
        problems.push({ scope, file, message: parsed.message });
        continue;
      }
      if (promptTemplateFileName(parsed.template.id) !== file) {
        problems.push({ scope, file, message: `the file name does not match its id "${parsed.template.id}"` });
        continue;
      }
      templates.push({ scope, file, template: parsed.template });
    } catch (error) {
      problems.push({ scope, file, message: describe(error) });
    }
  }
  return { templates, problems };
}

/** The template currently stored under `id`, or `null` (missing, unreadable or invalid). */
async function readExisting(location: Location, id: PromptTemplateId): Promise<PromptTemplate | null> {
  const dir = await readableDir(location);
  if (!dir) return null;
  const path = join(dir, promptTemplateFileName(id));
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size > PROMPT_FILE_MAX_BYTES) return null;
    const parsed = parsePromptTemplate(JSON.parse(await readFile(path, 'utf8')));
    return parsed.ok ? parsed.template : null;
  } catch {
    return null;
  }
}

/** Write a template file into a repository, confined to its checkout and atomic (temp file, then rename). */
async function writeRepoFile(root: string, file: string, text: string): Promise<GitOpResult> {
  const rel = `${PROMPTS_REPO_DIR}/${file}`;
  if (!(await ensureConfinedDirs(root, rel))) return failure(`Could not create ${PROMPTS_REPO_DIR} inside the repository`);
  const target = await confineParent(root, rel);
  if (!target) return failure(`${PROMPTS_REPO_DIR} is outside the repository`);
  if (await isSymlinkTarget(target)) return failure(`${rel} is a symlink; refusing to write through it`);
  const tmp = join(target.dir, `.${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
  try {
    await writeFile(tmp, text, { encoding: 'utf8', flag: 'wx' });
    await rename(tmp, targetPath(target));
    return ok();
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => undefined);
    return failure(`Could not save ${rel}`, describe(error));
  }
}

export function createPromptStore(opts: PromptStoreOptions): PromptStore {
  const now = opts.now ?? (() => new Date());
  /** Writes to one directory run one at a time, so a save's read-then-write never interleaves. */
  const queues = new Map<string, Promise<unknown>>();
  const serial = <T>(key: string, task: () => Promise<T>): Promise<T> => {
    const run = (queues.get(key) ?? Promise.resolve()).then(task, task);
    queues.set(key, run.catch(() => undefined));
    return run;
  };

  const locate = async (scope: PromptTemplateScope, repoId: string | undefined): Promise<Location | string> => {
    if (scope === 'user') return { kind: 'user', dir: opts.userDir };
    if (!repoId) return 'A repo-scoped prompt needs a repository';
    const root = await opts.workdir(repoId);
    return root ? { kind: 'repo', root } : `Unknown repository: ${repoId}`;
  };
  const keyOf = (location: Location): string => (location.kind === 'user' ? `user:${location.dir}` : `repo:${location.root}`);

  return {
    async list(repoId) {
      const user = await readEntries({ kind: 'user', dir: opts.userDir }, 'user').catch(() => ({ templates: [], problems: [] }));
      if (!repoId) return user;
      const root = await opts.workdir(repoId).catch(() => null);
      if (!root) return user;
      const repo = await readEntries({ kind: 'repo', root }, 'repo').catch(() => ({ templates: [], problems: [] }));
      return { templates: [...repo.templates, ...user.templates], problems: [...repo.problems, ...user.problems] };
    },

    async save(scope, repoId, template) {
      try {
        // The id is the file name: re-checked here, not only at the IPC boundary, since any caller may reach the store.
        if (!PromptTemplateIdSchema.safeParse(template.id).success) return failure(`Invalid prompt template id "${template.id}"`);
        const location = await locate(scope, repoId);
        if (typeof location === 'string') return failure(location);
        return await serial(keyOf(location), async () => {
          const previous = await readExisting(location, template.id);
          const stamp = now().toISOString();
          const stored: PromptTemplate = {
            ...template,
            createdAt: previous?.createdAt ?? template.createdAt ?? stamp,
            updatedAt: stamp,
          };
          const file = promptTemplateFileName(template.id);
          const text = `${JSON.stringify(stored, null, 2)}\n`;
          // Never write what the next load would refuse to read: the template would vanish on reload.
          if (Buffer.byteLength(text, 'utf8') > PROMPT_FILE_MAX_BYTES) {
            return failure(`Prompt template "${template.id}" is larger than ${PROMPT_FILE_MAX_BYTES} bytes. Remove some bookmarked outputs or shorten it.`);
          }
          if (location.kind === 'user') {
            await writePrivateFile(join(location.dir, file), text);
          } else {
            const written = await writeRepoFile(location.root, file, text);
            if (!written.ok) return written;
          }
          return ok<PromptTemplateEntry>({ scope, file, template: stored });
        });
      } catch (error) {
        return failure(`Could not save prompt template "${template.id}"`, describe(error));
      }
    },

    async delete(scope, repoId, id) {
      try {
        if (!PromptTemplateIdSchema.safeParse(id).success) return failure(`Invalid prompt template id "${id}"`);
        const location = await locate(scope, repoId);
        if (typeof location === 'string') return failure(location);
        return await serial(keyOf(location), async () => {
          const file = promptTemplateFileName(id);
          let path: string;
          if (location.kind === 'user') {
            path = join(location.dir, file);
          } else {
            const target = await confineParent(location.root, `${PROMPTS_REPO_DIR}/${file}`);
            if (!target) return failure(`No prompt template "${id}"`);
            path = targetPath(target);
          }
          try {
            // unlink removes a symlink itself, never what it points at.
            await unlink(path);
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return failure(`No prompt template "${id}"`);
            throw error;
          }
          return ok();
        });
      } catch (error) {
        return failure(`Could not delete prompt template "${id}"`, describe(error));
      }
    },
  };
}
