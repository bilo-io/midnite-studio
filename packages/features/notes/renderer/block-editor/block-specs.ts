import type { ComponentType } from 'react';
import {
  LuCode,
  LuHeading1,
  LuHeading2,
  LuHeading3,
  LuInfo,
  LuList,
  LuListOrdered,
  LuListTodo,
  LuMinus,
  LuPilcrow,
  LuTextQuote,
} from 'react-icons/lu';

import type { BlockType } from './model';

/**
 * The slash menu's catalogue — one entry per block kind a user can insert or
 * convert to. Unit C appends image/video entries here (their `type` must also
 * be in `BlockType`, with a markdown extension and an atom renderer).
 */
export interface BlockSpec {
  type: BlockType;
  label: string;
  /** The markdown shortcut that makes it, shown as a hint. */
  hint: string;
  keywords: readonly string[];
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}

export const BLOCK_SPECS: BlockSpec[] = [
  { type: 'paragraph', label: 'Text', hint: '', keywords: ['paragraph', 'plain', 'p'], icon: LuPilcrow },
  { type: 'heading1', label: 'Heading 1', hint: '#', keywords: ['h1', 'title'], icon: LuHeading1 },
  { type: 'heading2', label: 'Heading 2', hint: '##', keywords: ['h2', 'subtitle'], icon: LuHeading2 },
  { type: 'heading3', label: 'Heading 3', hint: '###', keywords: ['h3'], icon: LuHeading3 },
  { type: 'bullet', label: 'Bulleted list', hint: '-', keywords: ['ul', 'unordered', 'bullet'], icon: LuList },
  { type: 'numbered', label: 'Numbered list', hint: '1.', keywords: ['ol', 'ordered', 'number'], icon: LuListOrdered },
  { type: 'todo', label: 'To-do list', hint: '[]', keywords: ['task', 'check', 'checkbox', 'todo'], icon: LuListTodo },
  { type: 'quote', label: 'Quote', hint: '>', keywords: ['blockquote', 'citation'], icon: LuTextQuote },
  { type: 'callout', label: 'Callout', hint: '', keywords: ['note', 'tip', 'warning', 'alert', 'admonition'], icon: LuInfo },
  { type: 'code', label: 'Code', hint: '```', keywords: ['snippet', 'pre', 'fence'], icon: LuCode },
  { type: 'divider', label: 'Divider', hint: '---', keywords: ['hr', 'rule', 'separator', 'line'], icon: LuMinus },
];

/** Specs whose label or keywords contain `query` (case-insensitive), label matches first. */
export function filterSpecs(query: string, specs: readonly BlockSpec[] = BLOCK_SPECS): BlockSpec[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...specs];
  const byLabel = specs.filter((s) => s.label.toLowerCase().includes(q));
  const byKeyword = specs.filter((s) => !byLabel.includes(s) && s.keywords.some((k) => k.includes(q)));
  return [...byLabel, ...byKeyword];
}

/**
 * Markdown shortcuts typed at the start of a paragraph: the prefix (including
 * its trailing space) and what it turns the block into.
 */
export const MARKDOWN_SHORTCUTS: ReadonlyArray<{ prefix: string; type: BlockType; checked?: boolean }> = [
  { prefix: '# ', type: 'heading1' },
  { prefix: '## ', type: 'heading2' },
  { prefix: '### ', type: 'heading3' },
  { prefix: '- [ ] ', type: 'todo' },
  { prefix: '- [x] ', type: 'todo', checked: true },
  { prefix: '[] ', type: 'todo' },
  { prefix: '[ ] ', type: 'todo' },
  { prefix: '- ', type: 'bullet' },
  { prefix: '* ', type: 'bullet' },
  { prefix: '+ ', type: 'bullet' },
  { prefix: '1. ', type: 'numbered' },
  { prefix: '1) ', type: 'numbered' },
  { prefix: '> ', type: 'quote' },
];

/**
 * The shortcut a paragraph's new text triggers, if any. Matches only when the
 * text *is* the prefix plus what was already there — i.e. the user just typed
 * the prefix's final space (or the divider's last character) — so pasting
 * "- foo" mid-sentence never converts.
 */
export function matchShortcut(text: string, caret: number): { type: BlockType; rest: string; checked?: boolean } | null {
  if (/^(---|\*\*\*|___)$/.test(text) && caret === text.length) return { type: 'divider', rest: '' };
  for (const s of MARKDOWN_SHORTCUTS) {
    if (text.startsWith(s.prefix) && caret === s.prefix.length) {
      return { type: s.type, rest: text.slice(s.prefix.length), checked: s.checked };
    }
  }
  return null;
}

/** A paragraph reading ```` ```lang ```` when Enter is pressed becomes a code block. */
export function matchFence(text: string): { lang: string } | null {
  const m = /^(?:```|~~~)([\w+#.-]*)$/.exec(text);
  return m ? { lang: m[1]! } : null;
}
