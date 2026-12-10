import { mkdtemp, mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceDescriptor } from '@midnite/studio-shared';

import {
  createWorkspaceStore,
  type WorkspaceOpenRepoResult,
  type WorkspaceRepoEntry,
  type WorkspaceStore,
} from './workspace-store';

describe('workspace-store', () => {
  let root: string;
  let userDataDir: string;
  let wsDir: string;
  let repos: Map<string, WorkspaceRepoEntry>;
  let validGitPaths: Set<string>;
  let trashed: string[];
  let changedEvents: WorkspaceDescriptor[][];
  let openRepoSpy: ReturnType<typeof vi.fn<(path: string) => Promise<WorkspaceOpenRepoResult>>>;
  let store: WorkspaceStore;

  const makeStore = (overrides: Partial<Parameters<typeof createWorkspaceStore>[0]> = {}) => {
    const s = createWorkspaceStore({
      userDataDir,
      repoEntries: () => [...repos.values()],
      getRepo: (repoId) => repos.get(repoId),
      openRepo: openRepoSpy,
      trashItem: async (p) => {
        trashed.push(p);
        await rm(p, { force: true });
      },
      onChanged: (list) => changedEvents.push(list),
      debounceMs: 30,
      ...overrides,
    });
    return s;
  };

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'midnite-ws-test-'));
    userDataDir = join(root, 'userData');
    wsDir = join(root, 'org', 'my-ws');
    await mkdir(userDataDir, { recursive: true });
    await mkdir(wsDir, { recursive: true });

    repos = new Map();
    validGitPaths = new Set();
    trashed = [];
    changedEvents = [];
    openRepoSpy = vi.fn(async (p: string): Promise<WorkspaceOpenRepoResult> => {
      if (!validGitPaths.has(p)) {
        return { ok: false, message: `"${p}" is not a git repository.` };
      }
      const entry = { id: `repo:${p}`, path: p };
      repos.set(entry.id, entry);
      return { ok: true, repo: entry };
    });

    store = makeStore();
  });

  afterEach(async () => {
    store.dispose();
    await rm(root, { recursive: true, force: true });
  });

  it('parses a VS Code JSONC fixture with comments & trailing commas without rewriting it', async () => {
    const repoA = join(wsDir, 'repo-a');
    const siblingRepo = join(root, 'org', 'sibling');
    const notAGitDir = join(wsDir, 'notes');
    await mkdir(repoA, { recursive: true });
    await mkdir(siblingRepo, { recursive: true });
    await mkdir(notAGitDir, { recursive: true });
    validGitPaths.add(repoA);
    validGitPaths.add(siblingRepo);

    const fixture = `{
  // VS Code workspace comments should parse cleanly
  "folders": [
    { "path": "./repo-a" }, /* inline block comment */
    { "path": "../sibling", "name": "Sibling" },
    { "path": "notes" },
  ],
  "settings": {
    "editor.tabSize": 2,
  },
}
`;
    const filePath = join(wsDir, 'sample.code-workspace');
    await writeFile(filePath, fixture, 'utf8');

    const opened = await store.open(filePath);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;

    expect(opened.value.name).toBe('sample');
    expect(opened.value.filePath).toBe(filePath);
    expect(opened.value.folderPath).toBe(wsDir);
    expect(opened.value.members).toEqual([
      { path: repoA, repoId: `repo:${repoA}`, missing: false },
      { path: siblingRepo, repoId: `repo:${siblingRepo}`, missing: false },
      { path: notAGitDir, repoId: null, missing: true },
    ]);
    // Both git repos were auto-opened through repo-registry.
    expect(openRepoSpy).toHaveBeenCalledWith(repoA);
    expect(openRepoSpy).toHaveBeenCalledWith(siblingRepo);
    // File on disk was NOT rewritten — comments stay untouched.
    expect(await readFile(filePath, 'utf8')).toBe(fixture);
  });

  it('preserves unknown settings/extensions keys, assigns midnite.id on first write, and leaves no temp files', async () => {
    const repoA = join(wsDir, 'repo-a');
    const outsideRepo = join(root, 'outside', 'repo-b');
    await mkdir(repoA, { recursive: true });
    await mkdir(outsideRepo, { recursive: true });
    validGitPaths.add(repoA);
    validGitPaths.add(outsideRepo);
    repos.set(`repo:${repoA}`, { id: `repo:${repoA}`, path: repoA });
    repos.set(`repo:${outsideRepo}`, { id: `repo:${outsideRepo}`, path: outsideRepo });

    const filePath = join(wsDir, 'preserve.code-workspace');
    await writeFile(
      filePath,
      JSON.stringify(
        {
          folders: [],
          settings: { 'files.trimTrailingWhitespace': true, nested: { a: 1 } },
          extensions: { recommendations: ['esbenp.prettier-vscode'] },
        },
        null,
        2,
      ),
      'utf8',
    );

    const opened = await store.open(filePath);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const stableId = opened.value.id;

    // First write via addRepo assigns midnite.id (matching the stable read id) and preserves unknown keys.
    const addedInside = await store.addRepo({ id: stableId, repoId: `repo:${repoA}` });
    expect(addedInside.ok).toBe(true);
    const addedOutside = await store.addRepo({ id: stableId, repoId: `repo:${outsideRepo}` });
    expect(addedOutside.ok).toBe(true);
    if (!addedOutside.ok) return;
    expect(addedOutside.value.id).toBe(stableId);

    const rawOnDisk = await readFile(filePath, 'utf8');
    expect(rawOnDisk.endsWith('\n')).toBe(true);
    const parsed = JSON.parse(rawOnDisk) as Record<string, unknown>;
    expect(parsed.settings).toEqual({ 'files.trimTrailingWhitespace': true, nested: { a: 1 } });
    expect(parsed.extensions).toEqual({ recommendations: ['esbenp.prettier-vscode'] });
    expect(parsed.midnite).toEqual({ id: stableId });
    expect(parsed.folders).toEqual([{ path: 'repo-a' }, { path: outsideRepo }]);

    // Atomic write leaves no temp files in the directory.
    const dirEntries = await readdir(wsDir);
    expect(dirEntries.filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('creates a new workspace file and refuses when the file already exists', async () => {
    const created = await store.create({ folderPath: wsDir, name: 'fresh' });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const expectedPath = join(wsDir, 'fresh.code-workspace');
    expect(created.value.filePath).toBe(expectedPath);
    expect(created.value.name).toBe('fresh');
    expect(created.value.members).toEqual([]);

    const onDisk = await readFile(expectedPath, 'utf8');
    expect(onDisk.endsWith('\n')).toBe(true);
    expect(JSON.parse(onDisk)).toEqual({
      folders: [],
      midnite: { id: created.value.id },
    });

    // Refuses duplicate creation with { ok: false, kind: 'error' }.
    const dup = await store.create({ folderPath: wsDir, name: 'fresh' });
    expect(dup.ok).toBe(false);
    if (!dup.ok) {
      expect(dup.kind).toBe('error');
    }
  });

  it('returns an error descriptor for malformed or missing files and never drops them silently', async () => {
    const brokenPath = join(wsDir, 'broken.code-workspace');
    const missingPath = join(wsDir, 'gone.code-workspace');
    const badSchemaPath = join(wsDir, 'bad-schema.code-workspace');
    await writeFile(brokenPath, '{ "folders": [ unquoted }', 'utf8');
    await writeFile(badSchemaPath, JSON.stringify({ notFolders: [] }), 'utf8');

    await writeFile(
      join(userDataDir, 'workspaces.json'),
      JSON.stringify({ version: 1, paths: [brokenPath, missingPath, badSchemaPath] }, null, 2),
      'utf8',
    );

    const listed = await store.list();
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;

    expect(listed.value).toHaveLength(3);
    expect(listed.value[0]?.name).toBe('broken');
    expect(listed.value[0]?.error).toMatch(/JSONC/i);
    expect(listed.value[1]?.name).toBe('gone');
    expect(listed.value[1]?.error).toMatch(/not found/i);
    expect(listed.value[2]?.name).toBe('bad-schema');
    expect(listed.value[2]?.error).toMatch(/Invalid workspace/i);

    // None of them were dropped from workspaces.json.
    const index = JSON.parse(await readFile(join(userDataDir, 'workspaces.json'), 'utf8')) as {
      paths: string[];
    };
    expect(index.paths).toEqual([brokenPath, missingPath, badSchemaPath]);
  });

  it('renames a workspace file on disk without rewriting its contents', async () => {
    const originalContent = `// Keep this comment\n{ "folders": [] }\n`;
    const oldPath = join(wsDir, 'alpha.code-workspace');
    await writeFile(oldPath, originalContent, 'utf8');

    const opened = await store.open(oldPath);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;

    const renamed = await store.rename({ id: opened.value.id, name: 'beta' });
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) return;

    const newPath = join(wsDir, 'beta.code-workspace');
    expect(renamed.value.name).toBe('beta');
    expect(renamed.value.filePath).toBe(newPath);
    expect(await readFile(newPath, 'utf8')).toBe(originalContent);

    // Refuses collision with an existing workspace file.
    await writeFile(join(wsDir, 'taken.code-workspace'), '{"folders":[]}\n', 'utf8');
    const collide = await store.rename({ id: renamed.value.id, name: 'taken' });
    expect(collide.ok).toBe(false);
  });

  it('forgets without touching disk, and deletes via trashItem then forgets', async () => {
    const a = await store.create({ folderPath: wsDir, name: 'keep-on-disk' });
    const b = await store.create({ folderPath: wsDir, name: 'trash-me' });
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;

    const forgot = await store.forget(a.value.id);
    expect(forgot.ok).toBe(true);
    // Still exists on disk.
    expect(await readFile(a.value.filePath, 'utf8')).toContain(a.value.id);
    expect(trashed).toEqual([]);

    const deleted = await store.delete(b.value.id);
    expect(deleted.ok).toBe(true);
    expect(trashed).toEqual([b.value.filePath]);

    const remaining = await store.list();
    expect(remaining.ok).toBe(true);
    if (remaining.ok) expect(remaining.value).toEqual([]);
  });

  it('removes a repo from folders and sets/clears meta while enforcing icon containment', async () => {
    const repoA = join(wsDir, 'repo-a');
    const outsideDir = join(root, 'outside');
    await mkdir(repoA, { recursive: true });
    await mkdir(outsideDir, { recursive: true });
    validGitPaths.add(repoA);
    repos.set(`repo:${repoA}`, { id: `repo:${repoA}`, path: repoA });

    const insideIcon = join(repoA, 'logo.png');
    const outsideIcon = join(outsideDir, 'secret.png');
    const badExtFile = join(wsDir, 'notes.txt');
    const escapedSymlink = join(wsDir, 'escape.png');
    await writeFile(insideIcon, 'png-bytes');
    await writeFile(outsideIcon, 'png-bytes');
    await writeFile(badExtFile, 'text');
    await symlink(outsideIcon, escapedSymlink);

    const created = await store.create({ folderPath: wsDir, name: 'meta-ws' });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const id = created.value.id;

    await store.addRepo({ id, repoId: `repo:${repoA}` });

    // Valid icon inside member folder + color.
    const picked = await store.applyPickedIcon(id, insideIcon);
    expect(picked.ok).toBe(true);
    if (!picked.ok) return;
    expect(picked.value.icon).toBe(insideIcon);

    const colored = await store.setMeta({ id, color: 'purple' });
    expect(colored.ok).toBe(true);
    if (!colored.ok) return;
    expect(colored.value.color).toBe('purple');
    expect(colored.value.icon).toBe(insideIcon);

    // Refuses icon outside workspace folder & member folders.
    const outsideRes = await store.applyPickedIcon(id, outsideIcon);
    expect(outsideRes.ok).toBe(false);

    // Refuses symlink pointing outside workspace folder.
    const symlinkRes = await store.applyPickedIcon(id, escapedSymlink);
    expect(symlinkRes.ok).toBe(false);

    // Refuses disallowed extension.
    const badExtRes = await store.setMeta({ id, icon: badExtFile });
    expect(badExtRes.ok).toBe(false);

    // Clear icon and remove repo.
    const cleared = await store.setMeta({ id, icon: null, color: null });
    expect(cleared.ok).toBe(true);
    if (!cleared.ok) return;
    expect(cleared.value.icon).toBeNull();
    expect(cleared.value.color).toBeNull();

    const removed = await store.removeRepo({ id, repoId: `repo:${repoA}` });
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(removed.value.members).toEqual([]);
  });

  it('watches external edits with debounce and ignores Studio own writes', async () => {
    const repoA = join(wsDir, 'repo-a');
    await mkdir(repoA, { recursive: true });
    validGitPaths.add(repoA);

    const created = await store.create({ folderPath: wsDir, name: 'watched' });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const id = created.value.id;
    const filePath = created.value.filePath;

    // Wait past debounce so creation fs events settle, then clear captured events.
    await new Promise((r) => setTimeout(r, 120));
    changedEvents.length = 0;

    // Studio's own write emits once synchronously via setMeta, and the watcher must NOT emit a second time.
    const updated = await store.setMeta({ id, color: 'cyan' });
    expect(updated.ok).toBe(true);
    expect(changedEvents).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 120));
    expect(changedEvents).toHaveLength(1);

    // Now edit the file externally — watcher must detect it and push workspaceChanged.
    const externalDoc = {
      folders: [{ path: './repo-a' }],
      midnite: { id, color: 'green' },
    };
    await writeFile(filePath, `${JSON.stringify(externalDoc, null, 2)}\n`, 'utf8');

    await vi.waitFor(
      () => {
        expect(changedEvents.length).toBeGreaterThanOrEqual(2);
      },
      { timeout: 2000, interval: 25 },
    );
    const latest = changedEvents[changedEvents.length - 1]!;
    expect(latest[0]?.color).toBe('green');
    expect(latest[0]?.members).toEqual([
      { path: repoA, repoId: `repo:${repoA}`, missing: false },
    ]);
  });
});
