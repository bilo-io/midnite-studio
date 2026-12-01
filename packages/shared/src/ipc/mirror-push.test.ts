import { describe, expect, it } from 'vitest';

import { MirrorPushSetRequest, MirrorPushStatusRequest } from './schemas';

describe('mirror on push wire schemas', () => {
  it('needs a mirror URL only to enable', () => {
    expect(MirrorPushSetRequest.safeParse({ repoId: 'r', enabled: false }).success).toBe(true);
    expect(MirrorPushSetRequest.safeParse({ repoId: 'r', enabled: true }).success).toBe(false);
    expect(
      MirrorPushSetRequest.safeParse({ repoId: 'r', enabled: true, mirrorUrl: 'http://127.0.0.1:3000/a/b.git' }).success,
    ).toBe(true);
  });

  it('refuses a remote that could be read as an option', () => {
    expect(MirrorPushStatusRequest.safeParse({ repoId: 'r', remote: '--upload-pack=x' }).success).toBe(false);
    expect(MirrorPushSetRequest.safeParse({ repoId: 'r', remote: '-x', enabled: false }).success).toBe(false);
  });
});
