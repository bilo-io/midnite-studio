import { LuImage, LuVideo } from 'react-icons/lu';

import { isVideoSrc } from '@midnite/studio-shared';

import { BLOCK_SPECS, type BlockSpec } from './block-specs';
import { BLOCK_EXTENSIONS, type MarkdownBlockExtension } from './markdown';
import type { Block, BlockType } from './model';

/**
 * Image and video blocks (Notes unit C) — the markdown half and the slash entries,
 * registered on B's extension points by {@link registerMediaBlocks}.
 *
 * **Markdown form.** Both are an image on a line of its own:
 *
 *     ![alt](src)            ![alt](src "title")
 *
 * and a `src` with a video extension (`.mp4`, `.webm`, `.mov`) is a video. Image
 * syntax is the one form every markdown tool keeps verbatim; an HTML `<video>`
 * line is raw HTML that the preview escapes and many tools drop. Only that exact
 * shape is claimed — an image inside a sentence, a line with trailing spaces, an
 * alt holding brackets or a src holding spaces or parentheses stays a paragraph —
 * so writing it back reproduces the source byte for byte.
 *
 * **Why a function, not a side-effect import.** The notes package is
 * `sideEffects: false`, so a module imported only for its pushes would be
 * tree-shaken out of the bundle. The editor calls this at module scope instead;
 * it is idempotent.
 */

const MEDIA_LINE_RE = /^!\[([^[\]\n]*)\]\(([^\s()<>]+)(?: "([^"\n]*)")?\)$/;

/** Alt text that cannot break the line it is written on. */
export function cleanAlt(alt: string): string {
  return alt.replace(/[[\]]/g, '').replace(/\s*\n\s*/g, ' ');
}

/** A src the line form can hold: no whitespace, parentheses or angle brackets. */
export function isWritableSrc(src: string): boolean {
  return /^[^\s()<>]+$/.test(src);
}

function mediaExtension(type: Extract<BlockType, 'image' | 'video'>): MarkdownBlockExtension {
  const claims = (src: string) => (type === 'video') === isVideoSrc(src);
  return {
    type,
    matches(line) {
      const m = MEDIA_LINE_RE.exec(line);
      return m !== null && claims(m[2]!);
    },
    parse(lines, start) {
      const m = MEDIA_LINE_RE.exec(lines[start]!);
      if (!m || !claims(m[2]!)) return null;
      const props: Record<string, string> = { alt: m[1]!, src: m[2]! };
      if (m[3] !== undefined) props['title'] = m[3];
      return { block: { type, text: '', children: [], props }, next: start + 1 };
    },
    serialize(block) {
      const p = block.props ?? {};
      const title = p['title'] !== undefined ? ` "${p['title'].replace(/["\n]/g, '')}"` : '';
      return [`![${cleanAlt(p['alt'] ?? '')}](${p['src'] ?? ''}${title})`];
    },
    // A placeholder (no file chosen yet) writes nothing.
    isEmpty: (block) => !block.props?.['src'],
  };
}

export const IMAGE_EXTENSION = mediaExtension('image');
export const VIDEO_EXTENSION = mediaExtension('video');

export const MEDIA_SPECS: readonly BlockSpec[] = [
  { type: 'image', label: 'Image', hint: '![]()', keywords: ['picture', 'photo', 'screenshot', 'img', 'upload'], icon: LuImage },
  { type: 'video', label: 'Video', hint: '', keywords: ['movie', 'clip', 'recording', 'mp4', 'upload'], icon: LuVideo },
];

/** Put the image/video markdown extensions and slash entries on B's registries, once. */
export function registerMediaBlocks(): void {
  for (const ext of [IMAGE_EXTENSION, VIDEO_EXTENSION]) {
    if (!BLOCK_EXTENSIONS.includes(ext)) BLOCK_EXTENSIONS.push(ext);
  }
  for (const spec of MEDIA_SPECS) {
    if (!BLOCK_SPECS.some((s) => s.type === spec.type)) BLOCK_SPECS.push(spec);
  }
}

/** A fresh, filled-in media block's props. */
export function mediaProps(src: string, alt = ''): Block['props'] {
  return { alt: cleanAlt(alt), src };
}
