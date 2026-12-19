import { describe, expect, it } from 'vitest';

import { CONFIG_MEDIA_PATH } from '@midnite/studio-shared/admin-config';

import { MEDIA_PATH, mediaRewrites } from './media-rewrite';

describe('mediaRewrites', () => {
  it('serves the path the upload route writes URLs under', () => {
    expect(MEDIA_PATH).toBe(CONFIG_MEDIA_PATH);
  });

  it('maps /media/config/* onto the Blob store origin', () => {
    expect(mediaRewrites('https://abc.public.blob.vercel-storage.com/ignored/path')).toEqual([
      { source: '/media/config/:name', destination: 'https://abc.public.blob.vercel-storage.com/config/:name' },
    ]);
  });

  it('is empty without an https base', () => {
    expect(mediaRewrites(undefined)).toEqual([]);
    expect(mediaRewrites('  ')).toEqual([]);
    expect(mediaRewrites('http://abc.test')).toEqual([]);
    expect(mediaRewrites('not a url')).toEqual([]);
  });
});
