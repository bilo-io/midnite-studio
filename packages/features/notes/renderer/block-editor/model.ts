/**
 * The block editor's document model — pure data, no React.
 *
 * A note body is markdown; the editor holds it as a tree of {@link Block}s and
 * writes it back with `serializeBlocks`. Every block remembers the source
 * details markdown lets an author choose (bullet marker, numbering, fence,
 * indentation, blank lines before it) in `meta`, so an untouched document
 * serialises byte-for-byte to what was parsed. A block the editor creates has
 * no `meta` details and takes the defaults.
 *
 * **Extension point (images/video, Phase unit C).** A new block kind is three
 * additions, none of which touches the editor loop:
 *  1. its type here in {@link BlockType} (an *atom* kind like `divider` keeps
 *     its data in `props`, not `text`) and in {@link ATOM_TYPES};
 *  2. a {@link MarkdownBlockExtension} in `markdown.ts` (`BLOCK_EXTENSIONS`)
 *     that claims its source line(s) and writes them back;
 *  3. a slash-menu entry in `block-specs.ts` and an atom renderer in
 *     `ATOM_RENDERERS` (`atom-blocks.tsx`).
 */

export type BlockType =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'bullet'
  | 'numbered'
  | 'todo'
  | 'quote'
  | 'callout'
  | 'code'
  | 'divider'
  /** Unit C: `![alt](src "title")` on its own line — `props.src`/`alt`/`title`. */
  | 'image'
  /** Unit C: the same syntax with a video extension (`.mp4`, `.webm`, `.mov`). */
  | 'video';

export interface BlockMeta {
  /** Blank lines before this block in its region; `undefined` → the default rule. */
  gapBefore?: number;
  /** Leading spaces of the block's first line, relative to its region. */
  indent?: number;
  /** Bullet/todo marker character (`-`, `*`, `+`). */
  marker?: string;
  /** Numbered item: the number as written, and its delimiter (`.` or `)`). */
  num?: number;
  delim?: string;
  /** Spaces between a list marker and its content. */
  markerGap?: number;
  /** Todo: the check character as written (`x` or `X`). */
  checkChar?: string;
  /** Code: the fence as written (```` ``` ````, `~~~~`), its raw info string, its closing line, and whether it was closed. */
  fence?: string;
  info?: string;
  closeLine?: string;
  unclosed?: boolean;
  /** Quote/callout: lines were written `>text` with no space after the marker. */
  tight?: boolean;
  /** Divider: the rule as written (`---`, `***`, `___`, …). */
  rule?: string;
  /** Callout: the GitHub alert kind (`NOTE`, `TIP`, `WARNING`, …). */
  calloutKind?: string;
}

export interface Block {
  id: string;
  type: BlockType;
  /** The block's text — inline markdown is kept literally. Empty for atoms. */
  text: string;
  /** Todo state. */
  checked?: boolean;
  /** Code block info string (language). */
  lang?: string;
  /** Atom data (images/video in unit C). */
  props?: Record<string, string>;
  children: Block[];
  meta: BlockMeta;
}

export interface BlockDoc {
  blocks: Block[];
  /** Blank lines (split segments) after the last block — `1` is a trailing newline. */
  trailing: number;
  /** Line ending the source used. */
  eol: '\n' | '\r\n';
}

/** Blocks that hold no editable text (rendered by an atom renderer). */
export const ATOM_TYPES: ReadonlySet<BlockType> = new Set<BlockType>(['divider', 'image', 'video']);

/** List kinds — the only blocks markdown lets carry children. */
export const LIST_TYPES: ReadonlySet<BlockType> = new Set<BlockType>(['bullet', 'numbered', 'todo']);

export function isAtom(type: BlockType): boolean {
  return ATOM_TYPES.has(type);
}

export function canHaveChildren(type: BlockType): boolean {
  return LIST_TYPES.has(type);
}

let nextId = 0;
export function newBlockId(): string {
  nextId += 1;
  return `blk-${nextId.toString(36)}`;
}

export function createBlock(type: BlockType, text = '', extra: Partial<Block> = {}): Block {
  return {
    id: newBlockId(),
    type,
    text: isAtom(type) ? '' : text,
    children: [],
    meta: {},
    ...(type === 'todo' ? { checked: false } : {}),
    ...extra,
  };
}

/**
 * Turn a block into another kind, keeping its text and children. Source
 * details that belong to the old kind are dropped so the new one serialises
 * with its own defaults; the blank-line gap and indent stay.
 */
export function convertBlock(block: Block, type: BlockType): Block {
  if (block.type === type) return block;
  const { gapBefore, indent } = block.meta;
  const next: Block = {
    id: block.id,
    type,
    text: isAtom(type) ? '' : block.text,
    children: canHaveChildren(type) ? block.children : [],
    meta: { gapBefore, indent },
  };
  if (type === 'todo') next.checked = false;
  if (type === 'callout') next.meta.calloutKind = 'NOTE';
  return next;
}
