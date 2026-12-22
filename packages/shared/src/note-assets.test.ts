import { describe, expect, it } from 'vitest';

import { isVideoSrc, noteAssetUrl, parseNoteAssetUrl, sniffNoteAsset } from './note-assets';

const H = '0123456789abcdef0123456789abcdef';

describe('parseNoteAssetUrl', () => {
  it('round-trips noteAssetUrl', () => {
    expect(parseNoteAssetUrl(noteAssetUrl('n-1', `${H}.png`))).toEqual({ noteId: 'n-1', fileName: `${H}.png`, ext: 'png', media: 'image' });
    expect(parseNoteAssetUrl(noteAssetUrl('n', `${H}.webm`))?.media).toBe('video');
  });

  it.each([
    `mstudio-file://notes/../${H}.png`,
    `mstudio-file://notes/a/../${H}.png`,
    `mstudio-file://notes/%2e%2e/${H}.png`,
    `mstudio-file://notes/a/${H}.svg`,
    `mstudio-file://notes/a/${H.toUpperCase()}.png`,
    `mstudio-file://notes/a/${H}.png?x=1`,
    `mstudio-file://notes/a/b/${H}.png`,
    `mstudio-file://repo/a/${H}.png`,
    `https://example.com/${H}.png`,
    '',
  ])('refuses %s', (url) => {
    expect(parseNoteAssetUrl(url)).toBeNull();
  });
});

describe('isVideoSrc', () => {
  it('reads the extension, ignoring query and fragment', () => {
    expect(isVideoSrc('clip.MP4')).toBe(true);
    expect(isVideoSrc('https://x.test/a.webm?t=1#f')).toBe(true);
    expect(isVideoSrc('a.mov')).toBe(true);
    expect(isVideoSrc('a.png')).toBe(false);
    expect(isVideoSrc('mp4')).toBe(false);
    expect(isVideoSrc('')).toBe(false);
  });
});

describe('sniffNoteAsset', () => {
  const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
  const pad = (a: number[]) => new Uint8Array([...a, ...new Array(16).fill(0)]);
  it('recognises the allowed types by magic number', () => {
    expect(sniffNoteAsset(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('png');
    expect(sniffNoteAsset(pad([0xff, 0xd8, 0xff, 0xe1]))).toBe('jpg');
    expect(sniffNoteAsset(pad(ascii('GIF89a')))).toBe('gif');
    expect(sniffNoteAsset(pad([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP')]))).toBe('webp');
    expect(sniffNoteAsset(pad([0x1a, 0x45, 0xdf, 0xa3]))).toBe('webm');
    expect(sniffNoteAsset(pad([0, 0, 0, 0x18, ...ascii('ftypmp42')]))).toBe('mp4');
    expect(sniffNoteAsset(pad([0, 0, 0, 0x18, ...ascii('ftypqt  ')]))).toBe('mov');
  });
  it('refuses svg, heic/avif, short and unknown bytes', () => {
    expect(sniffNoteAsset(pad(ascii('<svg xmlns=')))).toBeNull();
    expect(sniffNoteAsset(pad([0, 0, 0, 0x18, ...ascii('ftypheic')]))).toBeNull();
    expect(sniffNoteAsset(pad([0, 0, 0, 0x18, ...ascii('ftypavif')]))).toBeNull();
    expect(sniffNoteAsset(new Uint8Array([0x89, 0x50]))).toBeNull();
    expect(sniffNoteAsset(pad(ascii('hello world')))).toBeNull();
  });
});
