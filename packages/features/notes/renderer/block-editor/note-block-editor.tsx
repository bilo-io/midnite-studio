import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, DragEvent, KeyboardEvent } from 'react';

import { BLOCK_SPECS, filterSpecs, matchFence, matchShortcut, type BlockSpec } from './block-specs';
import { BlockList, type DropIndicator } from './block-row';
import { applyMarkdownLink, removeMarkdownLink, toggleInlineFormat, type InlineFormatKind } from './inline-format';
import { parseMarkdown, serializeBlocks } from './markdown';
import { mediaFiles, NoteMediaContext, registerMediaAtoms, type NoteMediaPort } from './media-atoms';
import { mediaProps, registerMediaBlocks } from './media-blocks';
import { canHaveChildren, convertBlock, createBlock, isAtom, LIST_TYPES, type Block, type BlockDoc } from './model';
import { measureTextareaSelection, SelectionToolbar, type SelectionState } from './selection-toolbar';
import {
  canDrop,
  dropBlock,
  findBlock,
  flatten,
  indentBlock,
  insertAfter,
  insertBefore,
  moveBlock,
  outdentBlock,
  parentOf,
  removeBlock,
  updateBlock,
  type DropPosition,
} from './tree';

// Image and video blocks (unit C). Called, not side-effect imported: the package is `sideEffects: false`.
registerMediaBlocks();
registerMediaAtoms();

export interface NoteBlockEditorProps {
  /** The note body, as markdown. */
  value: string;
  /** Called with the new markdown after each user edit — never on mount. */
  onChange: (markdown: string) => void;
  /** Focus the first block on mount. */
  autoFocus?: boolean;
  /**
   * Saves pasted, dropped and picked images/videos as note assets (unit C). Absent:
   * file paste/drop is ignored and the media placeholders cannot upload.
   */
  media?: NoteMediaPort;
}

/** The drag payload type; nothing outside this editor reads it. */
export const BLOCK_DRAG_MIME = 'application/x-midnite-note-block';

type Caret = number | 'start' | 'end';

interface SlashState {
  blockId: string;
  /** Index of the `/` in the block's text. */
  start: number;
  query: string;
  active: number;
}

function load(value: string): BlockDoc {
  const doc = parseMarkdown(value);
  // Always something to type into; an empty paragraph serialises to nothing.
  if (doc.blocks.length === 0) doc.blocks = [createBlock('paragraph')];
  return doc;
}

/**
 * A Notion-style block editor over a markdown note body (unit B of the Notes
 * fleet). Each block is a textarea (or an atom renderer); inline markdown is
 * kept as typed. The editor owns a block tree parsed from `value` and writes
 * markdown back through `onChange`; a `value` that differs from what it last
 * wrote (an edit in the code view, another window) is re-parsed.
 */
export function NoteBlockEditor({ value, onChange, autoFocus, media }: NoteBlockEditorProps) {
  const [doc, setDoc] = useState<BlockDoc>(() => load(value));
  const docRef = useRef(doc);
  const lastEmitted = useRef(value);
  const rootRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<{ id: string; caret: Caret; selEnd?: number } | null>(null);
  const [slash, setSlash] = useState<SlashState | null>(null);
  const [blockMenuId, setBlockMenuId] = useState<string | null>(null);
  const [selection, setSelection] = useState<SelectionState | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropIndicator | null>(null);
  const [mediaStatus, setMediaStatus] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // An outside change (the code view, a sync) replaces the tree.
  useEffect(() => {
    if (value === lastEmitted.current) return;
    lastEmitted.current = value;
    const next = load(value);
    docRef.current = next;
    setDoc(next);
    setSlash(null);
    setBlockMenuId(null);
    setSelection(null);
  }, [value]);

  /** Apply a new tree: re-render, emit markdown, optionally move focus. */
  const commit = useCallback((blocks: Block[], focus?: { id: string; caret?: Caret; selEnd?: number }) => {
    const next: BlockDoc = { ...docRef.current, blocks: blocks.length ? blocks : [createBlock('paragraph')] };
    docRef.current = next;
    setDoc(next);
    if (focus) pendingFocus.current = { id: focus.id, caret: focus.caret ?? 'end', selEnd: focus.selEnd };
    const md = serializeBlocks(next);
    if (md !== lastEmitted.current) {
      lastEmitted.current = md;
      onChangeRef.current(md);
    }
  }, []);

  useLayoutEffect(() => {
    const want = pendingFocus.current;
    if (!want) return;
    pendingFocus.current = null;
    const el = rootRef.current?.querySelector<HTMLElement>(`[data-block-id="${want.id}"]`);
    if (!el) return;
    el.focus();
    if (el instanceof HTMLTextAreaElement) {
      const start = want.caret === 'start' ? 0 : want.caret === 'end' ? el.value.length : want.caret;
      const end = want.selEnd !== undefined ? want.selEnd : start;
      el.setSelectionRange(start, end);
    }
  });

  useEffect(() => {
    if (!autoFocus) return;
    const first = docRef.current.blocks[0];
    if (first) {
      pendingFocus.current = { id: first.id, caret: 'end' };
      setDoc((d) => ({ ...d }));
    }
  }, [autoFocus]);

  const blocks = doc.blocks;
  const order = useMemo(() => flatten(blocks), [blocks]);
  const neighbour = useCallback(
    (id: string, dir: -1 | 1): Block | null => {
      const flat = flatten(docRef.current.blocks);
      const k = flat.findIndex((b) => b.id === id);
      return flat[k + dir] ?? null;
    },
    [],
  );

  const slashItems = useMemo(() => (slash ? filterSpecs(slash.query) : []), [slash]);

  // ── edits ──────────────────────────────────────────────────────────────────

  /** Put `type` at `id`: convert an empty block in place, else insert a new one after it. */
  const placeBlock = useCallback(
    (id: string, spec: BlockSpec, remainingText: string) => {
      const tree = docRef.current.blocks;
      const fresh = createBlock(spec.type);
      let next: Block[];
      let target: Block;
      if (remainingText.trim() === '') {
        target = convertBlock({ ...findBlock(tree, id)!, text: '' }, spec.type);
        next = updateBlock(tree, id, () => target);
      } else {
        next = insertAfter(updateBlock(tree, id, (b) => ({ ...b, text: remainingText })), id, [fresh]);
        target = fresh;
      }
      if (isAtom(target.type)) {
        // An atom cannot hold the caret: give the user a paragraph after it.
        const para = createBlock('paragraph');
        commit(insertAfter(next, target.id, [para]), { id: para.id, caret: 'start' });
      } else {
        commit(next, { id: target.id, caret: 'start' });
      }
    },
    [commit],
  );

  const pickSlash = useCallback(
    (spec: BlockSpec) => {
      if (!slash) return;
      const b = findBlock(docRef.current.blocks, slash.blockId);
      setSlash(null);
      if (!b) return;
      const end = slash.start + 1 + slash.query.length;
      placeBlock(b.id, spec, b.text.slice(0, slash.start) + b.text.slice(end));
    },
    [slash, placeBlock],
  );

  const changeText = useCallback(
    (id: string, text: string, caret: number) => {
      const tree = docRef.current.blocks;
      const b = findBlock(tree, id);
      if (!b) return;

      // Markdown shortcuts at the start of a paragraph (and `[] ` in a bullet).
      if (b.type === 'paragraph' || b.type === 'bullet') {
        const hit = matchShortcut(text, caret);
        if (hit && (b.type === 'paragraph' || hit.type === 'todo')) {
          setSlash(null);
          if (hit.type === 'divider') {
            const para = createBlock('paragraph');
            commit(insertAfter(updateBlock(tree, id, (x) => convertBlock(x, 'divider')), id, [para]), { id: para.id, caret: 'start' });
          } else {
            commit(
              updateBlock(tree, id, (x) => ({ ...convertBlock(x, hit.type), text: hit.rest, ...(hit.checked ? { checked: true } : {}) })),
              { id, caret: 'start' },
            );
          }
          return;
        }
      }

      // The slash menu opens on a `/` typed at the start or after whitespace.
      if (b.type !== 'code') {
        if (text[caret - 1] === '/' && text.length === b.text.length + 1 && (caret === 1 || /\s/.test(text[caret - 2]!))) {
          setSlash({ blockId: id, start: caret - 1, query: '', active: 0 });
        } else if (slash?.blockId === id) {
          const query = text.slice(slash.start + 1, caret);
          if (caret <= slash.start || text[slash.start] !== '/' || /\s/.test(query)) setSlash(null);
          else setSlash({ ...slash, query, active: 0 });
        }
      }
      commit(updateBlock(tree, id, (x) => ({ ...x, text })));
    },
    [commit, slash],
  );

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>, b: Block) => {
      // An IME is mid-composition: Enter/arrows belong to it, not to the editor.
      if (e.nativeEvent.isComposing) return;
      const el = e.currentTarget;
      const caret = el.selectionStart;
      const collapsed = caret === el.selectionEnd;
      const mod = e.metaKey || e.ctrlKey;
      const tree = docRef.current.blocks;

      // The slash menu takes navigation keys while it is open.
      if (slash?.blockId === b.id) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const n = Math.max(slashItems.length, 1);
          setSlash({ ...slash, active: (slash.active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n });
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          const spec = slashItems[slash.active];
          if (spec) {
            e.preventDefault();
            pickSlash(spec);
            return;
          }
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setSlash(null);
          return;
        }
      }

      if (mod && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        commit(moveBlock(tree, b.id, e.key === 'ArrowUp' ? -1 : 1), { id: b.id, caret });
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        if (b.type === 'code' && !e.shiftKey) {
          const text = b.text.slice(0, caret) + '  ' + b.text.slice(el.selectionEnd);
          commit(updateBlock(tree, b.id, (x) => ({ ...x, text })), { id: b.id, caret: caret + 2 });
          return;
        }
        commit(e.shiftKey ? outdentBlock(tree, b.id) : indentBlock(tree, b.id), { id: b.id, caret });
        return;
      }

      if (e.key === 'Enter') {
        if (b.type === 'code') {
          if (!mod) return; // a newline in the code
          e.preventDefault();
          const para = createBlock('paragraph');
          commit(insertAfter(tree, b.id, [para]), { id: para.id, caret: 'start' });
          return;
        }
        if (e.shiftKey && !b.type.startsWith('heading')) return; // a soft line break
        e.preventDefault();
        const fence = b.type === 'paragraph' ? matchFence(b.text) : null;
        if (fence) {
          commit(updateBlock(tree, b.id, (x) => ({ ...convertBlock(x, 'code'), text: '', lang: fence.lang })), { id: b.id, caret: 'start' });
          return;
        }
        if (LIST_TYPES.has(b.type) && b.text === '') {
          // Enter on an empty item leaves the list: step out, or become text.
          const out = outdentBlock(tree, b.id);
          commit(out !== tree ? out : updateBlock(tree, b.id, (x) => convertBlock(x, 'paragraph')), { id: b.id, caret: 'start' });
          return;
        }
        const nextType = LIST_TYPES.has(b.type) ? b.type : 'paragraph';
        if (caret === 0 && b.text !== '') {
          // At the very start: open an empty block above, keep the caret here.
          commit(insertBefore(tree, b.id, [createBlock(nextType)]), { id: b.id, caret: 'start' });
          return;
        }
        const fresh = createBlock(nextType, b.text.slice(el.selectionEnd));
        const split = updateBlock(tree, b.id, (x) => ({ ...x, text: b.text.slice(0, caret) }));
        commit(insertAfter(split, b.id, [fresh]), { id: fresh.id, caret: 'start' });
        return;
      }

      if (e.key === 'Backspace' && collapsed && caret === 0) {
        e.preventDefault();
        if (b.type !== 'paragraph') {
          if (b.type === 'code' && b.text !== '') return;
          commit(updateBlock(tree, b.id, (x) => convertBlock(x, 'paragraph')), { id: b.id, caret: 'start' });
          return;
        }
        if (parentOf(tree, b.id)) {
          commit(outdentBlock(tree, b.id), { id: b.id, caret: 'start' });
          return;
        }
        const prev = neighbour(b.id, -1);
        if (!prev) return;
        if (isAtom(prev.type)) {
          commit(removeBlock(tree, prev.id), { id: b.id, caret: 'start' });
          return;
        }
        const joinAt = prev.text.length;
        const merged = updateBlock(tree, prev.id, (x) => ({ ...x, text: x.text + b.text }));
        commit(removeBlock(merged, b.id), { id: prev.id, caret: joinAt });
        return;
      }

      if (e.key === 'Delete' && collapsed && caret === b.text.length) {
        const next = neighbour(b.id, 1);
        if (next && !isAtom(next.type) && next.children.length === 0 && b.type !== 'code') {
          e.preventDefault();
          const merged = updateBlock(tree, b.id, (x) => ({ ...x, text: x.text + next.text }));
          commit(removeBlock(merged, next.id), { id: b.id, caret });
        }
        return;
      }

      // Arrow keys cross block boundaries from the first/last line or the ends.
      const before = b.text.slice(0, caret);
      const after = b.text.slice(el.selectionEnd);
      const target =
        (e.key === 'ArrowUp' && !before.includes('\n')) || (e.key === 'ArrowLeft' && collapsed && caret === 0)
          ? neighbour(b.id, -1)
          : (e.key === 'ArrowDown' && !after.includes('\n')) || (e.key === 'ArrowRight' && collapsed && caret === b.text.length)
            ? neighbour(b.id, 1)
            : null;
      if (target && !e.shiftKey) {
        e.preventDefault();
        pendingFocus.current = { id: target.id, caret: e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? 'end' : 'start' };
        setDoc((d) => ({ ...d }));
      }
    },
    [commit, neighbour, pickSlash, slash, slashItems],
  );

  /** Keys on a focused atom block (divider, image, video). */
  const onAtomKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>, b: Block) => {
      const tree = docRef.current.blocks;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        commit(moveBlock(tree, b.id, e.key === 'ArrowUp' ? -1 : 1), { id: b.id });
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        const land = neighbour(b.id, -1) ?? neighbour(b.id, 1);
        commit(removeBlock(tree, b.id), land ? { id: land.id } : undefined);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const para = createBlock('paragraph');
        commit(insertAfter(tree, b.id, [para]), { id: para.id, caret: 'start' });
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const target = neighbour(b.id, e.key === 'ArrowUp' ? -1 : 1);
        if (target) {
          e.preventDefault();
          pendingFocus.current = { id: target.id, caret: e.key === 'ArrowUp' ? 'end' : 'start' };
          setDoc((d) => ({ ...d }));
        }
      }
    },
    [commit, neighbour],
  );

  /**
   * Upload `files` in order and put each after `afterId` as an image/video block
   * (replacing `afterId` when it is an empty paragraph). The tree is re-read after
   * every upload, so typing while a file uploads is kept.
   */
  const insertMedia = useCallback(
    async (afterId: string | null, files: readonly File[]) => {
      if (!media || files.length === 0) return;
      setMediaStatus({ busy: true, error: null });
      let anchor = afterId;
      let error: string | null = null;
      for (const file of files) {
        const r = await media.upload(file);
        if (!r.ok) {
          error = r.message;
          continue;
        }
        const fresh = createBlock(r.media, '', { props: mediaProps(r.ref) });
        const tree = docRef.current.blocks;
        const at = anchor ? findBlock(tree, anchor) : null;
        let next: Block[];
        if (!at) next = [...tree, fresh];
        else if (at.type === 'paragraph' && at.text === '') next = removeBlock(insertAfter(tree, at.id, [fresh]), at.id);
        else next = insertAfter(tree, at.id, [fresh]);
        commit(next, { id: fresh.id });
        anchor = fresh.id;
      }
      setMediaStatus({ busy: false, error });
    },
    [commit, media],
  );

  const onPaste = useCallback(
    (e: ClipboardEvent<HTMLTextAreaElement>, b: Block) => {
      const files = media && b.type !== 'code' ? mediaFiles(e.clipboardData.files) : [];
      if (files.length > 0) {
        e.preventDefault();
        setSlash(null);
        void insertMedia(b.id, files);
        return;
      }
      const text = e.clipboardData.getData('text/plain');
      if (b.type === 'code' || !text.includes('\n')) return;
      const pasted = parseMarkdown(text).blocks;
      if (pasted.length === 0) return;
      e.preventDefault();
      setSlash(null);
      const tree = docRef.current.blocks;
      const last = pasted[pasted.length - 1]!;
      const lastFocusable = isAtom(last.type) ? pasted[0]! : last;
      const next = b.text === '' && b.type === 'paragraph' ? removeBlock(insertAfter(tree, b.id, pasted), b.id) : insertAfter(tree, b.id, pasted);
      commit(next, { id: lastFocusable.id });
    },
    [commit, insertMedia, media],
  );

  // ── drag and drop ──────────────────────────────────────────────────────────

  const onDragStart = useCallback((e: DragEvent<HTMLElement>, b: Block) => {
    e.dataTransfer.setData(BLOCK_DRAG_MIME, b.id);
    e.dataTransfer.effectAllowed = 'move';
    const row = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-block-line]');
    if (row && typeof e.dataTransfer.setDragImage === 'function') e.dataTransfer.setDragImage(row, 0, 0);
    setDragId(b.id);
    setSlash(null);
    setBlockMenuId(null);
    setSelection(null);
  }, []);

  const onDragOver = useCallback(
    (e: DragEvent<HTMLElement>, b: Block) => {
      if (!dragId) return;
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      // Upper half → before. Lower half → after, or nested under a list item
      // when the pointer is pushed right of its text start (Notion's gesture).
      const position: DropPosition =
        e.clientY < rect.top + rect.height / 2
          ? 'before'
          : canHaveChildren(b.type) && e.clientX > rect.left + NEST_THRESHOLD_PX
            ? 'child'
            : 'after';
      if (!canDrop(docRef.current.blocks, dragId, b.id, position)) {
        setDrop(null);
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setDrop((d) => (d?.id === b.id && d.position === position ? d : { id: b.id, position }));
    },
    [dragId],
  );

  const onDrop = useCallback(
    (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (!dragId) {
        const files = media ? mediaFiles(e.dataTransfer.files) : [];
        if (files.length > 0) {
          // Dropped on a row: after that block. On the empty area: at the end.
          const row = (e.target as HTMLElement).closest?.('[data-block-row]');
          void insertMedia(row?.getAttribute('data-block-row') ?? null, files);
          setDrop(null);
          return;
        }
      }
      const id = dragId ?? e.dataTransfer.getData(BLOCK_DRAG_MIME);
      if (id && drop) commit(dropBlock(docRef.current.blocks, id, drop.id, drop.position));
      setDragId(null);
      setDrop(null);
    },
    [commit, dragId, drop, insertMedia, media],
  );

  const onDragEnd = useCallback(() => {
    setDragId(null);
    setDrop(null);
  }, []);

  /** The gutter's `+`: a new paragraph below with the slash menu open. */
  const onInsertBelow = useCallback(
    (b: Block) => {
      const fresh = createBlock('paragraph', '/');
      setBlockMenuId(null);
      setSelection(null);
      commit(insertAfter(docRef.current.blocks, b.id, [fresh]), { id: fresh.id, caret: 1 });
      setSlash({ blockId: fresh.id, start: 0, query: '', active: 0 });
    },
    [commit],
  );

  // ── drag-handle block menu ─────────────────────────────────────────────────

  const toggleBlockMenu = useCallback((id: string) => {
    setSlash(null);
    setSelection(null);
    setBlockMenuId((cur) => (cur === id ? null : id));
  }, []);

  const closeBlockMenu = useCallback(() => setBlockMenuId(null), []);

  const convertFromMenu = useCallback(
    (b: Block, spec: BlockSpec) => {
      setBlockMenuId(null);
      const tree = docRef.current.blocks;
      const converted = convertBlock(b, spec.type);
      const next = updateBlock(tree, b.id, () => converted);
      if (isAtom(converted.type)) {
        const para = createBlock('paragraph');
        commit(insertAfter(next, converted.id, [para]), { id: para.id, caret: 'start' });
      } else {
        commit(next, { id: converted.id, caret: 'end' });
      }
    },
    [commit],
  );

  const deleteFromMenu = useCallback(
    (b: Block) => {
      setBlockMenuId(null);
      setSelection(null);
      const land = neighbour(b.id, -1) ?? neighbour(b.id, 1);
      commit(removeBlock(docRef.current.blocks, b.id), land ? { id: land.id } : undefined);
    },
    [commit, neighbour],
  );

  // ── text selection formatting toolbar ──────────────────────────────────────

  const onSelectionChange = useCallback((b: Block, el: HTMLTextAreaElement) => {
    if (b.type === 'code') {
      setSelection(null);
      return;
    }
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (start === end) {
      setSelection((cur) => (cur?.blockId === b.id ? null : cur));
      return;
    }
    const anchor = measureTextareaSelection(el, start, end);
    setSelection({
      blockId: b.id,
      start: Math.min(start, end),
      end: Math.max(start, end),
      text: el.value,
      anchor,
    });
  }, []);

  const applyFormat = useCallback(
    (kind: InlineFormatKind) => {
      if (!selection) return;
      const b = findBlock(docRef.current.blocks, selection.blockId);
      if (!b || b.type === 'code') return;
      const result = toggleInlineFormat(b.text, selection.start, selection.end, kind);
      commit(updateBlock(docRef.current.blocks, b.id, (x) => ({ ...x, text: result.text })), {
        id: b.id,
        caret: result.start,
        selEnd: result.end,
      });
      setSelection({
        ...selection,
        start: result.start,
        end: result.end,
        text: result.text,
      });
    },
    [commit, selection],
  );

  const applyLink = useCallback(
    (url: string) => {
      if (!selection) return;
      const b = findBlock(docRef.current.blocks, selection.blockId);
      if (!b || b.type === 'code') return;
      const result = applyMarkdownLink(b.text, selection.start, selection.end, url);
      commit(updateBlock(docRef.current.blocks, b.id, (x) => ({ ...x, text: result.text })), {
        id: b.id,
        caret: result.start,
        selEnd: result.end,
      });
      setSelection({
        ...selection,
        start: result.start,
        end: result.end,
        text: result.text,
      });
    },
    [commit, selection],
  );

  const removeLink = useCallback(() => {
    if (!selection) return;
    const b = findBlock(docRef.current.blocks, selection.blockId);
    if (!b || b.type === 'code') return;
    const result = removeMarkdownLink(b.text, selection.start, selection.end);
    commit(updateBlock(docRef.current.blocks, b.id, (x) => ({ ...x, text: result.text })), {
      id: b.id,
      caret: result.start,
      selEnd: result.end,
    });
    setSelection({
      ...selection,
      start: result.start,
      end: result.end,
      text: result.text,
    });
  }, [commit, selection]);

  const closeSelection = useCallback(() => setSelection(null), []);

  const api = useMemo(
    () => ({
      changeText,
      onKeyDown,
      onAtomKeyDown,
      onPaste,
      onDragStart,
      onDragOver,
      onDrop,
      onDragEnd,
      onInsertBelow,
      toggleBlockMenu,
      closeBlockMenu,
      convertFromMenu,
      deleteFromMenu,
      onSelectionChange,
      toggleTodo: (b: Block) => commit(updateBlock(docRef.current.blocks, b.id, (x) => ({ ...x, checked: !x.checked }))),
      setLang: (b: Block, lang: string) => commit(updateBlock(docRef.current.blocks, b.id, (x) => ({ ...x, lang }))),
      setProps: (b: Block, props: Record<string, string>) =>
        commit(updateBlock(docRef.current.blocks, b.id, (x) => ({ ...x, props: { ...x.props, ...props } }))),
      closeSlash: () => setSlash(null),
      pickSlash,
      hoverSlash: (active: number) => setSlash((s) => (s ? { ...s, active } : s)),
    }),
    [
      changeText,
      closeBlockMenu,
      commit,
      convertFromMenu,
      deleteFromMenu,
      onAtomKeyDown,
      onDragEnd,
      onDragOver,
      onDragStart,
      onDrop,
      onInsertBelow,
      onKeyDown,
      onPaste,
      onSelectionChange,
      pickSlash,
      toggleBlockMenu,
    ],
  );

  return (
    <div
      ref={rootRef}
      data-testid="note-block-editor"
      data-block-count={order.length}
      className="min-h-0 flex-1 overflow-y-auto px-4 py-6"
      onScroll={() => setSelection(null)}
      onDragOver={(e) => {
        // A block being moved, or files from outside (unit C) when there is somewhere to save them.
        if (dragId || (media && Array.from(e.dataTransfer.types).includes('Files'))) e.preventDefault();
      }}
      onDrop={onDrop}
    >
      <NoteMediaContext.Provider value={media ?? null}>
        <div className="mx-auto max-w-3xl">
          {(mediaStatus.busy || mediaStatus.error) && (
            <p
              role={mediaStatus.error ? 'alert' : 'status'}
              className={`mb-2 text-xs ${mediaStatus.error ? 'text-destructive' : 'text-muted-foreground'}`}
            >
              {mediaStatus.error ?? 'Uploading…'}
            </p>
          )}
          <BlockList
            blocks={blocks}
            api={api}
            slash={slash}
            slashItems={slashItems}
            blockSpecs={BLOCK_SPECS}
            blockMenuId={blockMenuId}
            drop={drop}
            dragId={dragId}
          />
        </div>
      </NoteMediaContext.Provider>
      {selection && (
        <SelectionToolbar
          selection={selection}
          onFormat={applyFormat}
          onApplyLink={applyLink}
          onRemoveLink={removeLink}
          onClose={closeSelection}
        />
      )}
    </div>
  );
}

/** How far right of a list item's line the pointer must be to nest a drop under it. */
export const NEST_THRESHOLD_PX = 96;

export type EditorApi = {
  changeText: (id: string, text: string, caret: number) => void;
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>, b: Block) => void;
  onAtomKeyDown: (e: KeyboardEvent<HTMLElement>, b: Block) => void;
  onPaste: (e: ClipboardEvent<HTMLTextAreaElement>, b: Block) => void;
  onDragStart: (e: DragEvent<HTMLElement>, b: Block) => void;
  onDragOver: (e: DragEvent<HTMLElement>, b: Block) => void;
  onDrop: (e: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onInsertBelow: (b: Block) => void;
  toggleBlockMenu: (id: string) => void;
  closeBlockMenu: () => void;
  convertFromMenu: (b: Block, spec: BlockSpec) => void;
  deleteFromMenu: (b: Block) => void;
  onSelectionChange: (b: Block, el: HTMLTextAreaElement) => void;
  toggleTodo: (b: Block) => void;
  setLang: (b: Block, lang: string) => void;
  setProps: (b: Block, props: Record<string, string>) => void;
  closeSlash: () => void;
  pickSlash: (spec: BlockSpec) => void;
  hoverSlash: (active: number) => void;
};
