import { lazy } from 'react';

/**
 * The Notes block editor (unit B of the Notes fleet) — a Notion-style editor
 * over a markdown note body.
 *
 * `NoteBlockEditor` is lazy: the editor is its own chunk, loaded the first
 * time the blocks display mode opens, so it never weighs on the entry chunk.
 * Render it inside a `<Suspense>`.
 *
 * Extension points for new block kinds (images and video, unit C): see the
 * header of `model.ts` — `BlockType`/`ATOM_TYPES` there, `BLOCK_EXTENSIONS` in
 * `markdown.ts`, `BLOCK_SPECS` in `block-specs.ts`, `ATOM_RENDERERS` in
 * `atom-blocks.tsx`.
 */
export const NoteBlockEditor = lazy(() => import('./note-block-editor').then((m) => ({ default: m.NoteBlockEditor })));

export type { NoteBlockEditorProps } from './note-block-editor';
