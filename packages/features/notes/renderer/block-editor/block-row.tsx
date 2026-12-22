import { useLayoutEffect, useRef } from 'react';
import type { TextareaHTMLAttributes } from 'react';
import { LuGripVertical, LuInfo, LuPlus } from 'react-icons/lu';

import { ATOM_RENDERERS } from './atom-blocks';
import { BlockMenu } from './block-menu';
import type { BlockSpec } from './block-specs';
import { numberRuns } from './markdown';
import { isAtom, type Block, type BlockType } from './model';
import type { EditorApi } from './note-block-editor';
import { SlashMenu } from './slash-menu';
import type { DropPosition } from './tree';

export interface DropIndicator {
  id: string;
  position: DropPosition;
}

interface ListProps {
  blocks: readonly Block[];
  api: EditorApi;
  slash: { blockId: string; active: number } | null;
  slashItems: readonly BlockSpec[];
  blockSpecs: readonly BlockSpec[];
  blockMenuId: string | null;
  drop: DropIndicator | null;
  dragId: string | null;
}

/** A sibling list; children render indented under their parent. */
export function BlockList(props: ListProps) {
  const nums = numberRuns(props.blocks);
  return (
    <>
      {props.blocks.map((b) => (
        <BlockRow key={b.id} {...props} block={b} num={nums.get(b.id)} />
      ))}
    </>
  );
}

const TEXT_CLASS: Partial<Record<BlockType, string>> = {
  heading1: 'text-2xl font-semibold leading-tight',
  heading2: 'text-xl font-semibold leading-tight',
  heading3: 'text-lg font-semibold leading-snug',
  quote: 'text-sm leading-relaxed italic text-muted-foreground',
  code: 'font-mono text-xs leading-relaxed',
};

const PLACEHOLDER: Partial<Record<BlockType, string>> = {
  heading1: 'Heading 1',
  heading2: 'Heading 2',
  heading3: 'Heading 3',
  bullet: 'List',
  numbered: 'List',
  todo: 'To-do',
  quote: 'Quote',
  callout: 'Callout',
  code: 'Code',
};

const LINE_PAD: Partial<Record<BlockType, string>> = {
  heading1: 'pt-5',
  heading2: 'pt-4',
  heading3: 'pt-3',
};

/** A textarea that grows with its content, so a block reads as flowing text. */
function AutoTextarea(props: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [props.value]);
  return <textarea ref={ref} rows={1} spellCheck {...props} />;
}

function BlockRow({
  block: b,
  num,
  api,
  slash,
  slashItems,
  blockSpecs,
  blockMenuId,
  drop,
  dragId,
}: ListProps & { block: Block; num: number | undefined }) {
  const indicator = drop?.id === b.id ? drop.position : null;
  const dragging = dragId === b.id;
  const menuOpen = blockMenuId === b.id;
  const Atom = isAtom(b.type) ? ATOM_RENDERERS[b.type] : undefined;

  const textarea = !isAtom(b.type) && (
    <AutoTextarea
      data-block-id={b.id}
      data-block-type={b.type}
      aria-label={`${PLACEHOLDER[b.type] ?? 'Text'} block`}
      value={b.text}
      placeholder={PLACEHOLDER[b.type] ?? "Type '/' for commands"}
      onChange={(e) => {
        api.changeText(b.id, e.target.value, e.target.selectionStart);
        api.onSelectionChange(b, e.currentTarget);
      }}
      onSelect={(e) => api.onSelectionChange(b, e.currentTarget)}
      onMouseUp={(e) => api.onSelectionChange(b, e.currentTarget)}
      onKeyUp={(e) => api.onSelectionChange(b, e.currentTarget)}
      onKeyDown={(e) => api.onKeyDown(e, b)}
      onPaste={(e) => api.onPaste(e, b)}
      onBlur={() => {
        if (slash?.blockId === b.id) api.closeSlash();
      }}
      // One font-size utility per element: two conflicting ones resolve by
      // stylesheet order, not class order (text-sm beat text-2xl here).
      className={`block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-foreground outline-none placeholder:text-muted-foreground/50 ${
        b.type === 'paragraph' ? 'placeholder:opacity-0 focus:placeholder:opacity-100' : ''
      } ${TEXT_CLASS[b.type] ?? 'text-sm leading-relaxed'} ${b.type === 'todo' && b.checked ? 'text-muted-foreground line-through' : ''}`}
    />
  );

  return (
    <div data-block-row={b.id} className={dragging ? 'opacity-40' : undefined}>
      <div
        data-block-line
        className={`group/line relative flex items-start gap-1 py-0.5 ${LINE_PAD[b.type] ?? ''}`}
        onDragOver={(e) => api.onDragOver(e, b)}
        onDrop={api.onDrop}
      >
        {/* Gutter: insert + drag handle, shown on hover (Notion-style). */}
        <div
          className={`flex w-11 shrink-0 items-center justify-end gap-0.5 pt-0.5 transition-opacity focus-within:opacity-100 group-hover/line:opacity-100 ${
            menuOpen ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <button
            type="button"
            tabIndex={-1}
            aria-label="Insert block below"
            onClick={() => api.onInsertBelow(b)}
            className="flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-accent-foreground"
          >
            <LuPlus className="h-3.5 w-3.5" aria-hidden />
          </button>
          <span
            role="button"
            tabIndex={-1}
            aria-label="Drag to move block or click for menu (Mod+Shift+Up/Down)"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            data-testid="block-drag-handle"
            draggable
            onClick={(e) => {
              e.stopPropagation();
              api.toggleBlockMenu(b.id);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                api.toggleBlockMenu(b.id);
              }
            }}
            onDragStart={(e) => api.onDragStart(e, b)}
            onDragEnd={api.onDragEnd}
            className="flex h-5 w-4 cursor-grab items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-accent-foreground active:cursor-grabbing"
          >
            <LuGripVertical className="h-3.5 w-3.5" aria-hidden />
          </span>
        </div>

        {/* Leading marker for lists. */}
        {b.type === 'bullet' && <span aria-hidden className="w-5 shrink-0 select-none pt-px text-center text-sm leading-relaxed text-muted-foreground">•</span>}
        {b.type === 'numbered' && (
          <span aria-hidden className="min-w-5 shrink-0 select-none pr-1 pt-px text-right text-sm leading-relaxed text-muted-foreground tabular-nums">
            {num ?? 1}.
          </span>
        )}
        {b.type === 'todo' && (
          <button
            type="button"
            role="checkbox"
            aria-checked={!!b.checked}
            aria-label={b.checked ? 'Mark as not done' : 'Mark as done'}
            onClick={() => api.toggleTodo(b)}
            className={`mr-1 mt-[3px] flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] leading-none ${
              b.checked ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/60 bg-transparent'
            }`}
          >
            {b.checked ? '✓' : ''}
          </button>
        )}

        <div className="min-w-0 flex-1">
          {Atom ? (
            <div
              data-block-id={b.id}
              data-block-type={b.type}
              tabIndex={0}
              role="group"
              aria-label={`${b.type} block`}
              onKeyDown={(e) => api.onAtomKeyDown(e, b)}
              className="rounded outline-none ring-ring focus:ring-1"
            >
              <Atom block={b} onProps={(p) => api.setProps(b, p)} />
            </div>
          ) : b.type === 'quote' ? (
            <div className="border-l-2 border-border pl-3">{textarea}</div>
          ) : b.type === 'callout' ? (
            <div className="flex gap-2 rounded-md border border-border bg-muted/40 px-3 py-2">
              <LuInfo className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden title={b.meta.calloutKind} />
              {textarea}
            </div>
          ) : b.type === 'code' ? (
            <div className="relative rounded-md border border-border bg-muted/60 px-3 py-2">
              <input
                aria-label="Code language"
                value={b.lang ?? ''}
                placeholder="language"
                onChange={(e) => api.setLang(b, e.target.value.replace(/\s/g, ''))}
                className="absolute right-2 top-1 w-24 border-0 bg-transparent text-right font-mono text-[10px] text-muted-foreground outline-none placeholder:text-muted-foreground/40"
              />
              {textarea}
            </div>
          ) : (
            textarea
          )}
        </div>

        {slash?.blockId === b.id && (
          <SlashMenu items={slashItems} activeIndex={slash.active} onPick={api.pickSlash} onHover={api.hoverSlash} />
        )}

        {menuOpen && (
          <BlockMenu
            specs={blockSpecs}
            currentType={b.type}
            onConvert={(spec) => api.convertFromMenu(b, spec)}
            onDelete={() => api.deleteFromMenu(b)}
            onClose={api.closeBlockMenu}
          />
        )}

        {indicator && (
          <div
            aria-hidden
            data-testid="block-drop-indicator"
            data-position={indicator}
            className={`pointer-events-none absolute right-0 h-0.5 rounded bg-primary ${
              indicator === 'before' ? '-top-px' : '-bottom-px'
            } ${indicator === 'child' ? 'left-[4.5rem]' : 'left-12'}`}
          />
        )}
      </div>

      {b.children.length > 0 && (
        <div className="pl-6">
          <BlockList
            blocks={b.children}
            api={api}
            slash={slash}
            slashItems={slashItems}
            blockSpecs={blockSpecs}
            blockMenuId={blockMenuId}
            drop={drop}
            dragId={dragId}
          />
        </div>
      )}
    </div>
  );
}
