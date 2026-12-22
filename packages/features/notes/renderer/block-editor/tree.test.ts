import { describe, expect, it } from 'vitest';

import { parseMarkdown, serializeBlocks } from './markdown';
import type { Block } from './model';
import {
  canDrop,
  dropBlock,
  flatten,
  indentBlock,
  moveBlock,
  outdentBlock,
  removeBlock,
} from './tree';

/** Run a tree op over parsed markdown and write the result back. */
function apply(md: string, op: (blocks: Block[], idOf: (text: string) => string) => Block[]): string {
  const doc = parseMarkdown(md);
  const idOf = (text: string) => flatten(doc.blocks).find((b) => b.text === text)!.id;
  return serializeBlocks({ ...doc, blocks: op(doc.blocks, idOf) });
}

describe('indent / outdent', () => {
  it('indents a list item under the previous item', () => {
    expect(apply('- a\n- b\n', (t, id) => indentBlock(t, id('b')))).toBe('- a\n  - b\n');
  });

  it('carries the block’s own children along when indenting', () => {
    expect(apply('- a\n- b\n  - c\n', (t, id) => indentBlock(t, id('b')))).toBe('- a\n  - b\n    - c\n');
  });

  it('refuses to indent the first block or under a non-list block', () => {
    const doc = parseMarkdown('para\n\n- a\n');
    const [para, a] = doc.blocks;
    expect(indentBlock(doc.blocks, para!.id)).toBe(doc.blocks);
    expect(indentBlock(doc.blocks, a!.id)).toBe(doc.blocks);
  });

  it('nests a paragraph under a list item with the blank line markdown needs', () => {
    expect(apply('- a\n\npara\n', (t, id) => indentBlock(t, id('para')))).toBe('- a\n\n  para\n');
  });

  it('outdents to just after the parent, leaving later siblings with the parent', () => {
    expect(apply('- a\n  - b\n  - c\n', (t, id) => outdentBlock(t, id('b')))).toBe('- a\n  - c\n- b\n');
  });

  it('does nothing when outdenting a top-level block', () => {
    const doc = parseMarkdown('- a\n');
    expect(outdentBlock(doc.blocks, doc.blocks[0]!.id)).toBe(doc.blocks);
  });

  it('never mutates its input', () => {
    const doc = parseMarkdown('- a\n- b\n');
    const before = JSON.stringify(doc.blocks);
    indentBlock(doc.blocks, doc.blocks[1]!.id);
    expect(JSON.stringify(doc.blocks)).toBe(before);
  });
});

describe('moveBlock (keyboard)', () => {
  it('swaps with the previous and next sibling', () => {
    expect(apply('- a\n- b\n- c\n', (t, id) => moveBlock(t, id('c'), -1))).toBe('- a\n- c\n- b\n');
    expect(apply('- a\n- b\n- c\n', (t, id) => moveBlock(t, id('a'), 1))).toBe('- b\n- a\n- c\n');
  });

  it('renumbers a numbered list after a move', () => {
    expect(apply('1. a\n2. b\n3. c\n', (t, id) => moveBlock(t, id('c'), -1))).toBe('1. a\n2. c\n3. b\n');
  });

  it('steps out of a nested list at its edges', () => {
    expect(apply('- p\n  - a\n  - b\n', (t, id) => moveBlock(t, id('a'), -1))).toBe('- a\n- p\n  - b\n');
    expect(apply('- p\n  - a\n  - b\n- q\n', (t, id) => moveBlock(t, id('b'), 1))).toBe('- p\n  - a\n- b\n- q\n');
  });

  it('is a no-op at the edge of the document', () => {
    const doc = parseMarkdown('a\n\nb\n');
    expect(moveBlock(doc.blocks, doc.blocks[0]!.id, -1)).toBe(doc.blocks);
    expect(moveBlock(doc.blocks, doc.blocks[1]!.id, 1)).toBe(doc.blocks);
  });

  it('moves headings and paragraphs with canonical spacing', () => {
    expect(apply('# T\n\nbody\n', (t, id) => moveBlock(t, id('body'), -1))).toBe('body\n\n# T\n');
  });
});

describe('dropBlock (drag and drop)', () => {
  it('drops before and after a target', () => {
    expect(apply('- a\n- b\n- c\n', (t, id) => dropBlock(t, id('a'), id('c'), 'after'))).toBe('- b\n- c\n- a\n');
    expect(apply('- a\n- b\n- c\n', (t, id) => dropBlock(t, id('c'), id('a'), 'before'))).toBe('- c\n- a\n- b\n');
  });

  it('nests as the first child of a list item', () => {
    expect(apply('- a\n  - x\n- b\n', (t, id) => dropBlock(t, id('b'), id('a'), 'child'))).toBe('- a\n  - b\n  - x\n');
  });

  it('lifts a nested block out to the top level', () => {
    expect(apply('- a\n  - b\n\npara\n', (t, id) => dropBlock(t, id('b'), id('para'), 'after'))).toBe('- a\n\npara\n\n- b\n');
  });

  it('refuses drops into the block itself, its subtree, or a non-list block as child', () => {
    const doc = parseMarkdown('- a\n  - b\n\npara\n');
    const [a, para] = doc.blocks;
    const b = a!.children[0]!;
    expect(canDrop(doc.blocks, a!.id, a!.id, 'after')).toBe(false);
    expect(canDrop(doc.blocks, a!.id, b.id, 'after')).toBe(false);
    expect(canDrop(doc.blocks, b.id, para!.id, 'child')).toBe(false);
    expect(dropBlock(doc.blocks, a!.id, b.id, 'child')).toBe(doc.blocks);
    expect(canDrop(doc.blocks, para!.id, a!.id, 'child')).toBe(true);
  });
});

describe('removeBlock', () => {
  it('lifts the removed block’s children into its place', () => {
    expect(apply('- a\n  - b\n- c\n', (t, id) => removeBlock(t, id('a')))).toBe('- b\n- c\n');
  });
});
