import { canHaveChildren, type Block } from './model';

/**
 * Pure operations on the block tree. Each one returns a new tree (the input is
 * never mutated) or the same reference when the operation does not apply, so
 * a caller can tell a no-op by identity.
 */

export type DropPosition = 'before' | 'after' | 'child';

interface Location {
  siblings: Block[];
  index: number;
  parent: Block | null;
}

function clone(blocks: readonly Block[]): Block[] {
  return blocks.map((b) => ({ ...b, meta: { ...b.meta }, children: clone(b.children) }));
}

function locate(blocks: Block[], id: string, parent: Block | null = null): Location | null {
  for (let index = 0; index < blocks.length; index += 1) {
    const b = blocks[index]!;
    if (b.id === id) return { siblings: blocks, index, parent };
    const inner = locate(b.children, id, b);
    if (inner) return inner;
  }
  return null;
}

export function findBlock(blocks: readonly Block[], id: string): Block | null {
  for (const b of blocks) {
    if (b.id === id) return b;
    const inner = findBlock(b.children, id);
    if (inner) return inner;
  }
  return null;
}

/** The parent of `id`, or `null` at the top level (or when absent). */
export function parentOf(blocks: readonly Block[], id: string): Block | null {
  return locate(blocks as Block[], id)?.parent ?? null;
}

/** Every block in reading order (depth-first). */
export function flatten(blocks: readonly Block[]): Block[] {
  return blocks.flatMap((b) => [b, ...flatten(b.children)]);
}

/**
 * A block that moves takes the defaults where it lands: the blank lines and
 * indent it was parsed with belonged to its old neighbours, and so did its
 * number in a numbered run.
 */
function settle(b: Block): Block {
  delete b.meta.gapBefore;
  delete b.meta.indent;
  delete b.meta.num;
  return b;
}

export function updateBlock(blocks: readonly Block[], id: string, patch: (b: Block) => Block): Block[] {
  const next = clone(blocks);
  const loc = locate(next, id);
  if (!loc) return blocks as Block[];
  loc.siblings[loc.index] = patch(loc.siblings[loc.index]!);
  return next;
}

/** Insert `items` as siblings after `id` (or at the end when `id` is null/absent). */
export function insertAfter(blocks: readonly Block[], id: string | null, items: Block[]): Block[] {
  const next = clone(blocks);
  const loc = id ? locate(next, id) : null;
  if (!loc) next.push(...items);
  else loc.siblings.splice(loc.index + 1, 0, ...items);
  return next;
}

export function insertBefore(blocks: readonly Block[], id: string, items: Block[]): Block[] {
  const next = clone(blocks);
  const loc = locate(next, id);
  if (!loc) next.unshift(...items);
  else loc.siblings.splice(loc.index, 0, ...items);
  return next;
}

/** Remove a block; its children take its place (so deleting a parent never loses them). */
export function removeBlock(blocks: readonly Block[], id: string): Block[] {
  const next = clone(blocks);
  const loc = locate(next, id);
  if (!loc) return blocks as Block[];
  const [gone] = loc.siblings.splice(loc.index, 1);
  loc.siblings.splice(loc.index, 0, ...gone!.children.map(settle));
  return next;
}

/** Tab: become the last child of the previous sibling, if that can hold children. */
export function indentBlock(blocks: readonly Block[], id: string): Block[] {
  const next = clone(blocks);
  const loc = locate(next, id);
  if (!loc || loc.index === 0) return blocks as Block[];
  const prev = loc.siblings[loc.index - 1]!;
  if (!canHaveChildren(prev.type)) return blocks as Block[];
  const [b] = loc.siblings.splice(loc.index, 1);
  prev.children.push(settle(b!));
  return next;
}

/** Shift+Tab: move out to sit right after the parent. Later siblings stay with the parent. */
export function outdentBlock(blocks: readonly Block[], id: string): Block[] {
  const next = clone(blocks);
  const loc = locate(next, id);
  if (!loc?.parent) return blocks as Block[];
  const outer = locate(next, loc.parent.id)!;
  const [b] = loc.siblings.splice(loc.index, 1);
  outer.siblings.splice(outer.index + 1, 0, settle(b!));
  return next;
}

/**
 * Mod+Shift+Up/Down: swap with the neighbouring sibling; at the edge of a
 * nested list, step out to sit before/after the parent.
 */
export function moveBlock(blocks: readonly Block[], id: string, dir: -1 | 1): Block[] {
  const next = clone(blocks);
  const loc = locate(next, id);
  if (!loc) return blocks as Block[];
  const target = loc.index + dir;
  if (target >= 0 && target < loc.siblings.length) {
    const [b] = loc.siblings.splice(loc.index, 1);
    loc.siblings.splice(target, 0, settle(b!));
    settle(loc.siblings[loc.index]!);
    return next;
  }
  if (!loc.parent) return blocks as Block[];
  const outer = locate(next, loc.parent.id)!;
  const [b] = loc.siblings.splice(loc.index, 1);
  outer.siblings.splice(dir === -1 ? outer.index : outer.index + 1, 0, settle(b!));
  return next;
}

/** Whether `id` may be dropped at `targetId`/`position` (never into itself or its own subtree). */
export function canDrop(blocks: readonly Block[], id: string, targetId: string, position: DropPosition): boolean {
  if (id === targetId) return false;
  const moving = findBlock(blocks, id);
  const target = findBlock(blocks, targetId);
  if (!moving || !target) return false;
  if (findBlock(moving.children, targetId)) return false;
  return position !== 'child' || canHaveChildren(target.type);
}

/** Drag and drop: move `id` before/after `targetId`, or in as its first child. */
export function dropBlock(blocks: readonly Block[], id: string, targetId: string, position: DropPosition): Block[] {
  if (!canDrop(blocks, id, targetId, position)) return blocks as Block[];
  const next = clone(blocks);
  const from = locate(next, id)!;
  const [b] = from.siblings.splice(from.index, 1);
  settle(b!);
  const to = locate(next, targetId)!;
  if (position === 'child') to.siblings[to.index]!.children.unshift(b!);
  else to.siblings.splice(position === 'before' ? to.index : to.index + 1, 0, b!);
  return next;
}
