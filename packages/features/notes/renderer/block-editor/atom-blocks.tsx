import type { ComponentType } from 'react';

import type { Block, BlockType } from './model';

/**
 * Renderers for atom blocks — blocks with no editable text, which the editor
 * shows as one focusable unit (Backspace deletes it, Enter adds a paragraph
 * below, arrows move past it). Unit C registers `image` and `video` here; a
 * renderer may update its own data through `onProps` (e.g. alt text, a caption).
 */
export interface AtomBlockProps {
  block: Block;
  onProps: (props: Record<string, string>) => void;
}

function Divider() {
  return <hr className="my-2 border-0 border-t border-border" />;
}

export const ATOM_RENDERERS: Partial<Record<BlockType, ComponentType<AtomBlockProps>>> = {
  divider: Divider,
};
