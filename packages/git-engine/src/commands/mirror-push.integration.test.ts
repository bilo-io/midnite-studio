import { afterEach, describe, expect, it } from 'vitest';

import { TempRepo } from '../testing/temp-repo';
import { disableMirrorPush, enableMirrorPush, mirrorPushStatus, validateMirrorUrl } from './mirror-push';
import { push } from './sync';

/**
 * Against real git: what "mirror on push" is, is the exact `git config` it leaves behind, and the
 * ordering rule (seed the fetch URL as a pushurl before adding the mirror) is git behaviour no fake
 * would catch. Runs in vitest/node because no browser capability is involved.
 */
const MIRROR = 'http://127.0.0.1:3000/bilo/midnite.git';

describe('mirror on push', () => {
  const repos: TempRepo[] = [];
  const make = async (options?: { bare?: boolean }): Promise<TempRepo> => {
    const repo = await TempRepo.create(options);
    repos.push(repo);
    return repo;
  };
  afterEach(async () => {
    await Promise.all(repos.splice(0).map((r) => r.cleanup()));
  });
  const config = async (repo: TempRepo, pattern: string): Promise<string> =>
    (await repo.git(['config', '--get-regexp', pattern]).catch(() => '')).toString().trim();

  it('enabling seeds the fetch URL as a pushurl first, then adds the mirror', async () => {
    const repo = await make();
    await repo.git(['remote', 'add', 'origin', 'git@github.com:bilo-io/midnite-studio.git']);

    const result = await enableMirrorPush(repo.path, { mirrorUrl: MIRROR });

    expect(result.ok).toBe(true);
    expect(await config(repo, '^remote\\.origin\\.')).toBe(
      [
        'remote.origin.url git@github.com:bilo-io/midnite-studio.git',
        'remote.origin.fetch +refs/heads/*:refs/remotes/origin/*',
        'remote.origin.pushurl git@github.com:bilo-io/midnite-studio.git',
        'remote.origin.midniteseeded true',
        `remote.origin.pushurl ${MIRROR}`,
        `remote.origin.midnitemirror ${MIRROR}`,
      ].join('\n'),
    );
    await expect(mirrorPushStatus(repo.path)).resolves.toMatchObject({
      enabled: true,
      mirrorUrl: MIRROR,
      pushUrls: ['git@github.com:bilo-io/midnite-studio.git', MIRROR],
    });
  });

  it('disabling restores the no-pushurl state exactly', async () => {
    const repo = await make();
    await repo.git(['remote', 'add', 'origin', 'git@github.com:bilo-io/midnite-studio.git']);
    const before = await config(repo, '^remote\\.');
    await enableMirrorPush(repo.path, { mirrorUrl: MIRROR });

    const result = await disableMirrorPush(repo.path);

    expect(result.ok).toBe(true);
    expect(await config(repo, '^remote\\.')).toBe(before);
    await expect(mirrorPushStatus(repo.path)).resolves.toMatchObject({ enabled: false, pushUrls: [] });
  });

  it('is idempotent in both directions', async () => {
    const repo = await make();
    await repo.git(['remote', 'add', 'origin', 'https://github.com/o/r.git']);
    await enableMirrorPush(repo.path, { mirrorUrl: MIRROR });
    const once = await config(repo, '^remote\\.origin\\.');
    await enableMirrorPush(repo.path, { mirrorUrl: MIRROR });
    expect(await config(repo, '^remote\\.origin\\.')).toBe(once);
    await disableMirrorPush(repo.path);
    expect((await disableMirrorPush(repo.path)).ok).toBe(true);
  });

  it('leaves a pushurl the user set themselves alone', async () => {
    const repo = await make();
    await repo.git(['remote', 'add', 'origin', 'https://github.com/o/r.git']);
    await repo.git(['remote', 'set-url', '--push', 'origin', 'git@github.com:o/r.git']);
    await enableMirrorPush(repo.path, { mirrorUrl: MIRROR });
    expect(await config(repo, '^remote\\.origin\\.pushurl')).toBe(
      `remote.origin.pushurl git@github.com:o/r.git\nremote.origin.pushurl ${MIRROR}`,
    );

    await disableMirrorPush(repo.path);

    expect(await config(repo, '^remote\\.origin\\.')).toContain('remote.origin.pushurl git@github.com:o/r.git');
    expect(await config(repo, '^remote\\.origin\\.')).not.toContain(MIRROR);
  });

  it('refuses an unknown remote, a different live mirror and a bad URL without writing', async () => {
    const repo = await make();
    await repo.git(['remote', 'add', 'origin', 'https://github.com/o/r.git']);
    const before = await config(repo, '^remote\\.');
    const nope = await enableMirrorPush(repo.path, { remote: 'nope', mirrorUrl: MIRROR });
    expect(nope.ok).toBe(false);
    const bad = await enableMirrorPush(repo.path, { mirrorUrl: 'ext::sh -c touch /tmp/x' });
    expect(bad.ok).toBe(false);
    expect(await config(repo, '^remote\\.')).toBe(before);

    await enableMirrorPush(repo.path, { mirrorUrl: MIRROR });
    const other = await enableMirrorPush(repo.path, { mirrorUrl: 'http://127.0.0.1:3001/a/b.git' });
    expect(other.ok).toBe(false);
  });

  describe('push', () => {
    /** A repo with one commit, `origin` and a mirror both bare local paths (config written directly, as validation only admits URLs). */
    const wire = async (originUrl: string, mirrorUrl: string) => {
      const work = await make();
      await work.commitFile('a.txt', 'a', 'first');
      await work.git(['remote', 'add', 'origin', originUrl]);
      await work.git(['config', 'remote.origin.pushurl', originUrl]);
      await work.git(['config', '--add', 'remote.origin.pushurl', mirrorUrl]);
      await work.git(['config', 'remote.origin.midnitemirror', mirrorUrl]);
      return work;
    };
    const tip = async (bare: TempRepo) => (await bare.git(['rev-parse', 'refs/heads/main']).catch(() => '')).toString().trim();

    it('pushes to both targets', async () => {
      const origin = await make({ bare: true });
      const mirror = await make({ bare: true });
      const work = await wire(origin.path, mirror.path);

      const result = await push(work.path, { remote: 'origin', branch: 'main', setUpstream: true });

      expect(result).toEqual({ ok: true, data: undefined });
      const head = (await work.git(['rev-parse', 'HEAD'])).toString().trim();
      expect(await tip(origin)).toBe(head);
      expect(await tip(mirror)).toBe(head);
      // the throwaway remote leaves no trace: the tracking ref and upstream are the real remote's
      expect((await work.git(['rev-parse', 'refs/remotes/origin/main'])).toString().trim()).toBe(head);
      expect((await work.git(['config', 'branch.main.remote'])).toString().trim()).toBe('origin');
      expect(await config(work, '^remote\\.midnite-push-target')).toBe('');
    });

    it('a dead mirror does not block origin, and is reported on its own', async () => {
      const origin = await make({ bare: true });
      const work = await wire(origin.path, '/nonexistent/mirror.git');

      const result = await push(work.path, { remote: 'origin', branch: 'main' });

      expect(await tip(origin)).toBe((await work.git(['rev-parse', 'HEAD'])).toString().trim());
      expect(result.ok).toBe(false);
      if (result.ok === false && result.kind === 'error') expect(result.message).toMatch(/^Pushed to origin, but the push to the local forge failed/);
    });

    it('a dead origin does not block the mirror, and is reported on its own', async () => {
      const mirror = await make({ bare: true });
      const work = await wire('/nonexistent/origin.git', mirror.path);

      const result = await push(work.path, { remote: 'origin', branch: 'main' });

      expect(await tip(mirror)).toBe((await work.git(['rev-parse', 'HEAD'])).toString().trim());
      expect(result.ok).toBe(false);
      if (result.ok === false && result.kind === 'error') expect(result.message).toMatch(/^Push to origin failed: .*The local forge mirror was updated\.$/);
    });
  });
});

describe('validateMirrorUrl', () => {
  it.each([
    ['http://127.0.0.1:3000/bilo/midnite.git', null],
    ['http://localhost:3000/bilo/midnite', null],
    ['https://forge.example.com/bilo/midnite.git', null],
    ['ssh://git@forge.example.com/bilo/midnite.git', null],
  ])('accepts %s', (url, expected) => {
    expect(validateMirrorUrl(url)).toBe(expected);
  });

  it.each([
    'ext::sh -c touch /tmp/x',
    'fd::17/foo',
    '--upload-pack=evil',
    'http://example.com/bilo/midnite.git',
    'http://user:pw@127.0.0.1:3000/a/b.git',
    'file:///tmp/x/y',
    'http://127.0.0.1:3000/onlyone',
    'http://127.0.0.1:3000/a/b.git\nhttp://evil',
    '',
  ])('refuses %j', (url) => {
    expect(validateMirrorUrl(url)).not.toBeNull();
  });
});
