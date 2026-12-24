// @vitest-environment node
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';

import { createRecordingContext } from '@midnite/studio-runtime';
import { CHANNELS, NOTE_IMAGE_MAX_BYTES } from '@midnite/studio-shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createNoteAssetStore } from './note-assets';
import { notesMain, nullNotesStore, type NotesStore } from './index';

let dirs: string[] = [];
const tempDir = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mstudio-note-assets-'));
  dirs.push(dir);
  return dir;
};
afterEach(async () => {
  await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
  dirs = [];
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 9]);
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const MP4 = new Uint8Array([0, 0, 0, 0x18, ...ascii('ftypisom'), 0, 0, 2, 0]);
const MOV = new Uint8Array([0, 0, 0, 0x14, ...ascii('ftypqt  '), 0, 0, 2, 0]);
const HEIC = new Uint8Array([0, 0, 0, 0x18, ...ascii('ftypheic'), 0, 0, 0, 0]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

describe('createNoteAssetStore', () => {
  it('stores by content hash under notes/assets/<noteId> and answers an mstudio-file ref', async () => {
    const dir = await tempDir();
    const store = createNoteAssetStore(dir);
    const r = await store.save('note-1', PNG);
    expect(r).toMatchObject({ ok: true, media: 'image' });
    if (!r.ok) return;
    expect(r.ref).toMatch(/^mstudio-file:\/\/notes\/note-1\/[0-9a-f]{32}\.png$/);
    const files = await readdir(join(dir, 'notes', 'assets', 'note-1'));
    expect(files).toEqual([r.ref.split('/').pop()]);
    expect(new Uint8Array(await readFile(join(dir, 'notes', 'assets', 'note-1', files[0]!)))).toEqual(PNG);
    // The same bytes again: same name, still one file.
    const again = await store.save('note-1', PNG);
    expect(again).toEqual(r);
    expect(await readdir(join(dir, 'notes', 'assets', 'note-1'))).toHaveLength(1);
  });

  it('takes the type from the bytes, not a name', async () => {
    const store = createNoteAssetStore(await tempDir());
    expect(await store.save('n', JPG)).toMatchObject({ ok: true, media: 'image', ref: expect.stringMatching(/\.jpg$/) });
    expect(await store.save('n', MP4)).toMatchObject({ ok: true, media: 'video', ref: expect.stringMatching(/\.mp4$/) });
    expect(await store.save('n', MOV)).toMatchObject({ ok: true, media: 'video', ref: expect.stringMatching(/\.mov$/) });
  });

  it('refuses SVG, HEIC, unknown and empty bytes', async () => {
    const store = createNoteAssetStore(await tempDir());
    expect(await store.save('n', SVG)).toMatchObject({ ok: false, kind: 'unsupported' });
    expect(await store.save('n', HEIC)).toMatchObject({ ok: false, kind: 'unsupported' });
    expect(await store.save('n', new TextEncoder().encode('#!/bin/sh\nrm -rf ~\n'))).toMatchObject({ ok: false, kind: 'unsupported' });
    expect(await store.save('n', new Uint8Array())).toMatchObject({ ok: false, kind: 'invalid' });
  });

  it('caps the size', async () => {
    const store = createNoteAssetStore(await tempDir());
    const big = new Uint8Array(NOTE_IMAGE_MAX_BYTES + 1);
    big.set(PNG);
    expect(await store.save('n', big)).toMatchObject({ ok: false, kind: 'too-large' });
  });

  it('rejects a note id that is not one safe segment', async () => {
    const dir = await tempDir();
    const store = createNoteAssetStore(dir);
    for (const id of ['../x', '..', 'a/b', 'a\\b', '', 'a b', '%2e%2e']) {
      expect(await store.save(id, PNG)).toMatchObject({ ok: false, kind: 'invalid' });
    }
    expect(await readdir(dir)).toEqual([]);
  });

  it('resolves only the exact asset URL shape, inside the assets dir', async () => {
    const dir = await tempDir();
    const store = createNoteAssetStore(dir);
    const name = `${'a'.repeat(32)}.png`;
    expect(store.resolveUrl(`mstudio-file://notes/n1/${name}`)).toBe(join(dir, 'notes', 'assets', 'n1', name));
    for (const bad of [
      `mstudio-file://notes/../${name}`,
      `mstudio-file://notes/n1/../../${name}`,
      `mstudio-file://notes/%2e%2e/${name}`,
      `mstudio-file://notes/n1/${'a'.repeat(32)}.svg`,
      `mstudio-file://notes/n1/notes.json`,
      `mstudio-file://notes/n1/x/${name}`,
      `mstudio-file://notes/n1/${name}?as=image`,
      `mstudio-file://capture/n1/${name}`,
      `file:///etc/passwd`,
      '',
    ]) {
      expect(store.resolveUrl(bad)).toBeNull();
    }
    const resolved = store.resolveUrl(`mstudio-file://notes/n1/${name}`)!;
    expect(resolved.startsWith(join(dir, 'notes', 'assets') + sep)).toBe(true);
  });

  it('removes a note’s assets and nothing else', async () => {
    const dir = await tempDir();
    const store = createNoteAssetStore(dir);
    await store.save('keep', PNG);
    await store.save('drop', JPG);
    await store.removeNote('drop');
    await store.removeNote('../keep'); // refused, not resolved
    expect(await readdir(join(dir, 'notes', 'assets'))).toEqual(['keep']);
    await expect(store.removeNote('never-existed')).resolves.toBeUndefined();
  });
});

describe('notes.saveAsset IPC', () => {
  const store = (): NotesStore => nullNotesStore;

  it('answers the store’s envelope, and an error envelope when there is no asset store', async () => {
    const dir = await tempDir();
    const assets = createNoteAssetStore(dir);
    const ctx = createRecordingContext();
    notesMain.register(ctx, { store, assets: () => assets });
    expect(await ctx.invoke(CHANNELS.notesSaveAsset, { noteId: 'n1', bytes: PNG })).toMatchObject({ ok: true, media: 'image' });
    expect(await ctx.invoke(CHANNELS.notesSaveAsset, { noteId: 'n1', bytes: SVG })).toMatchObject({ ok: false, kind: 'unsupported' });

    const bare = createRecordingContext();
    notesMain.register(bare, { store });
    expect(await bare.invoke(CHANNELS.notesSaveAsset, { noteId: 'n1', bytes: PNG })).toMatchObject({ ok: false, kind: 'error' });
  });

  it('rejects a malformed payload with an envelope, never a throw', async () => {
    const ctx = createRecordingContext();
    const warn = vi.fn();
    notesMain.register(ctx, { store, assets: () => createNoteAssetStore('/nonexistent'), warn });
    expect(await ctx.invoke(CHANNELS.notesSaveAsset, { noteId: '../x', bytes: PNG })).toMatchObject({ ok: false, kind: 'invalid' });
    expect(await ctx.invoke(CHANNELS.notesSaveAsset, { noteId: 'n1', bytes: 'not bytes' })).toMatchObject({ ok: false, kind: 'invalid' });
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('turns a store failure into an error envelope', async () => {
    const ctx = createRecordingContext();
    notesMain.register(ctx, {
      store,
      assets: () => ({ save: async () => Promise.reject(new Error('disk full')), removeNote: async () => {}, resolveUrl: () => null }),
    });
    expect(await ctx.invoke(CHANNELS.notesSaveAsset, { noteId: 'n1', bytes: PNG })).toEqual({ ok: false, kind: 'error', message: 'disk full' });
  });

  it('deletes a note’s assets with the note', async () => {
    const ctx = createRecordingContext();
    const removeNote = vi.fn(async () => {});
    notesMain.register(ctx, { store, assets: () => ({ save: vi.fn(), removeNote, resolveUrl: () => null }) });
    await ctx.invoke(CHANNELS.notesDelete, { id: 'n1', repoId: 'r1' });
    expect(removeNote).toHaveBeenCalledWith('n1');
  });
});
