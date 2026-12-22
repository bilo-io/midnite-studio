import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NoteBlockEditor, NEST_THRESHOLD_PX } from './note-block-editor';

afterEach(cleanup);

function setup(initial: string) {
  const onChange = vi.fn<(md: string) => void>();
  function Harness() {
    const [value, setValue] = useState(initial);
    return (
      <>
        <NoteBlockEditor
          value={value}
          onChange={(md) => {
            onChange(md);
            setValue(md);
          }}
        />
        <button type="button" data-testid="external" onClick={() => setValue('# Replaced\n')} />
      </>
    );
  }
  const utils = render(<Harness />);
  const blocks = () => Array.from(utils.container.querySelectorAll<HTMLElement>('[data-block-id]'));
  const textareas = () => Array.from(utils.container.querySelectorAll<HTMLTextAreaElement>('textarea[data-block-id]'));
  const last = () => onChange.mock.calls.at(-1)?.[0];
  return { ...utils, onChange, blocks, textareas, last };
}

/** Type a full new value into a block textarea (caret lands at the end). */
function type(el: HTMLTextAreaElement, value: string) {
  fireEvent.change(el, { target: { value } });
}

function key(el: HTMLElement, k: string, opts: { caret?: number; shift?: boolean; mod?: boolean } = {}) {
  if (el instanceof HTMLTextAreaElement && opts.caret !== undefined) el.setSelectionRange(opts.caret, opts.caret);
  fireEvent.keyDown(el, { key: k, shiftKey: !!opts.shift, metaKey: !!opts.mod });
}

describe('NoteBlockEditor', () => {
  it('renders one block per markdown block, nested under list parents, without emitting on mount', () => {
    const { blocks, container, onChange } = setup('# Title\n\n- a\n  - b\n\n---\n');
    expect(blocks().map((b) => b.dataset.blockType)).toEqual(['heading1', 'bullet', 'bullet', 'divider']);
    const child = container.querySelector('[data-block-row] [data-block-row] textarea') as HTMLTextAreaElement;
    expect(child.value).toBe('b');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('emits markdown as the user types', () => {
    const { textareas, last } = setup('Hello\n');
    type(textareas()[0]!, 'Hello world');
    expect(last()).toBe('Hello world\n');
  });

  it('offers one empty paragraph for an empty note', () => {
    const { textareas, onChange } = setup('');
    expect(textareas()).toHaveLength(1);
    type(textareas()[0]!, 'first');
    expect(onChange).toHaveBeenLastCalledWith('first');
  });

  it('turns markdown shortcuts into blocks', () => {
    const { textareas, last } = setup('');
    type(textareas()[0]!, '## ');
    expect(textareas()[0]!.dataset.blockType).toBe('heading2');
    type(textareas()[0]!, 'Sub');
    expect(last()).toBe('## Sub');
  });

  it('turns `- ` then `[] ` into a to-do, and the checkbox toggles it', () => {
    const { textareas, last } = setup('');
    type(textareas()[0]!, '- ');
    type(textareas()[0]!, '[] ');
    expect(textareas()[0]!.dataset.blockType).toBe('todo');
    type(textareas()[0]!, 'ship');
    expect(last()).toBe('- [ ] ship');
    fireEvent.click(screen.getByRole('checkbox'));
    expect(last()).toBe('- [x] ship');
  });

  it('turns `---` into a divider followed by a fresh paragraph', () => {
    const { blocks, textareas } = setup('');
    type(textareas()[0]!, '---');
    expect(blocks().map((b) => b.dataset.blockType)).toEqual(['divider', 'paragraph']);
    expect(document.activeElement).toBe(textareas()[0]);
  });

  it('turns ```lang + Enter into a code block', () => {
    const { textareas, last } = setup('');
    type(textareas()[0]!, '```ts');
    key(textareas()[0]!, 'Enter');
    expect(textareas()[0]!.dataset.blockType).toBe('code');
    type(textareas()[0]!, 'const a = 1;');
    expect(last()).toBe('```ts\nconst a = 1;\n```');
  });

  it('splits a block on Enter and continues a list', () => {
    const { textareas, last } = setup('- onetwo\n');
    key(textareas()[0]!, 'Enter', { caret: 3 });
    expect(textareas().map((t) => t.value)).toEqual(['one', 'two']);
    expect(last()).toBe('- one\n- two\n');
    expect(document.activeElement).toBe(textareas()[1]);
  });

  it('leaves Enter to an IME that is mid-composition', () => {
    const { textareas, onChange } = setup('- ab\n');
    textareas()[0]!.setSelectionRange(1, 1);
    fireEvent.keyDown(textareas()[0]!, { key: 'Enter', isComposing: true });
    expect(textareas()).toHaveLength(1);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('leaves a list on Enter in an empty item', () => {
    const { textareas } = setup('- a\n');
    key(textareas()[0]!, 'Enter', { caret: 1 });
    key(textareas()[1]!, 'Enter', { caret: 0 });
    expect(textareas()[1]!.dataset.blockType).toBe('paragraph');
  });

  it('indents with Tab and outdents with Shift+Tab', () => {
    const { textareas, last } = setup('- a\n- b\n');
    key(textareas()[1]!, 'Tab');
    expect(last()).toBe('- a\n  - b\n');
    key(textareas()[1]!, 'Tab', { shift: true });
    expect(last()).toBe('- a\n- b\n');
  });

  it('moves a block with Mod+Shift+Up/Down', () => {
    const { textareas, last } = setup('- a\n- b\n- c\n');
    key(textareas()[2]!, 'ArrowUp', { mod: true, shift: true });
    expect(last()).toBe('- a\n- c\n- b\n');
    key(textareas()[0]!, 'ArrowDown', { mod: true, shift: true });
    expect(last()).toBe('- c\n- a\n- b\n');
  });

  it('merges into the previous block on Backspace at the start', () => {
    const { textareas, last } = setup('one\n\ntwo\n');
    key(textareas()[1]!, 'Backspace', { caret: 0 });
    expect(textareas().map((t) => t.value)).toEqual(['onetwo']);
    expect(last()).toBe('onetwo\n');
  });

  it('turns a heading back into text on Backspace at the start', () => {
    const { textareas, last } = setup('# Big\n');
    key(textareas()[0]!, 'Backspace', { caret: 0 });
    expect(last()).toBe('Big\n');
  });

  it('opens the slash menu on `/`, filters it, and converts the block on Enter', () => {
    const { textareas, last } = setup('');
    type(textareas()[0]!, '/');
    expect(screen.getByTestId('block-slash-menu')).toBeTruthy();
    type(textareas()[0]!, '/quo');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Quote>']);
    key(textareas()[0]!, 'Enter');
    expect(screen.queryByTestId('block-slash-menu')).toBeNull();
    expect(textareas()[0]!.dataset.blockType).toBe('quote');
    type(textareas()[0]!, 'wise');
    expect(last()).toBe('> wise');
  });

  it('inserts a new block after a non-empty one from the slash menu', () => {
    const { blocks, textareas } = setup('text\n');
    type(textareas()[0]!, 'text ');
    type(textareas()[0]!, 'text /');
    fireEvent.click(screen.getByTestId('slash-item-divider'));
    expect(blocks().map((b) => b.dataset.blockType)).toEqual(['paragraph', 'divider', 'paragraph']);
    expect(textareas()[0]!.value).toBe('text ');
  });

  it('closes the slash menu on Escape', () => {
    const { textareas } = setup('');
    type(textareas()[0]!, '/');
    key(textareas()[0]!, 'Escape');
    expect(screen.queryByTestId('block-slash-menu')).toBeNull();
  });

  it('deletes a focused divider with Backspace', () => {
    const { blocks, last } = setup('a\n\n---\n\nb\n');
    const divider = blocks().find((b) => b.dataset.blockType === 'divider')!;
    key(divider, 'Backspace');
    expect(last()).toBe('a\n\nb\n');
  });

  it('pastes multi-line markdown as blocks', () => {
    const { blocks, textareas } = setup('');
    fireEvent.paste(textareas()[0]!, { clipboardData: { getData: () => '# H\n\n- x\n- y' } });
    expect(blocks().map((b) => b.dataset.blockType)).toEqual(['heading1', 'bullet', 'bullet']);
  });

  it('re-parses when the value changes from outside', () => {
    const { textareas } = setup('old\n');
    act(() => screen.getByTestId('external').click());
    expect(textareas()[0]!.dataset.blockType).toBe('heading1');
    expect(textareas()[0]!.value).toBe('Replaced');
  });

  describe('drag and drop', () => {
    /** jsdom has no layout: give every block line a 20px-tall box at x=0. */
    function layout(container: HTMLElement) {
      container.querySelectorAll<HTMLElement>('[data-block-line]').forEach((line, k) => {
        line.getBoundingClientRect = () => ({ top: k * 20, bottom: k * 20 + 20, left: 0, right: 600, height: 20, width: 600, x: 0, y: k * 20, toJSON: () => ({}) });
      });
    }
    const dataTransfer = () => {
      const store: Record<string, string> = {};
      return { setData: (t: string, v: string) => (store[t] = v), getData: (t: string) => store[t] ?? '', effectAllowed: '', dropEffect: '' };
    };

    /** jsdom has no DragEvent, so fireEvent.dragOver drops the coordinates: build one from MouseEvent. */
    function pointerDrag(type: string, dt: object, clientX: number, clientY: number) {
      const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });
      Object.defineProperty(ev, 'dataTransfer', { value: dt });
      return ev;
    }

    function drag(container: HTMLElement, from: number, to: number, clientX: number, half: 'top' | 'bottom') {
      const handles = container.querySelectorAll<HTMLElement>('[data-testid="block-drag-handle"]');
      const dt = dataTransfer();
      fireEvent.dragStart(handles[from]!, { dataTransfer: dt });
      layout(container);
      const line = container.querySelectorAll<HTMLElement>('[data-block-line]')[to]!;
      const clientY = to * 20 + (half === 'top' ? 2 : 18);
      fireEvent(line, pointerDrag('dragover', dt, clientX, clientY));
      const indicator = container.querySelector<HTMLElement>('[data-testid="block-drop-indicator"]');
      fireEvent(line, pointerDrag('drop', dt, clientX, clientY));
      return indicator?.dataset.position;
    }

    it('moves a block below another', () => {
      const { container, last } = setup('- a\n- b\n- c\n');
      expect(drag(container, 0, 2, 10, 'bottom')).toBe('after');
      expect(last()).toBe('- b\n- c\n- a\n');
    });

    it('moves a block above another', () => {
      const { container, last } = setup('- a\n- b\n- c\n');
      expect(drag(container, 2, 0, 10, 'top')).toBe('before');
      expect(last()).toBe('- c\n- a\n- b\n');
    });

    it('nests under a list item when dropped right of its text start', () => {
      const { container, last } = setup('- a\n- b\n');
      expect(drag(container, 1, 0, NEST_THRESHOLD_PX + 10, 'bottom')).toBe('child');
      expect(last()).toBe('- a\n  - b\n');
    });

    it('never nests under a paragraph', () => {
      const { container, onChange } = setup('text\n\n- b\n');
      expect(drag(container, 1, 0, NEST_THRESHOLD_PX + 10, 'bottom')).toBe('after');
      // Dropped where it already was: the markdown is unchanged, so nothing is emitted.
      expect(onChange).not.toHaveBeenCalled();
    });

    it('refuses to drop a parent into its own child', () => {
      const { container, onChange } = setup('- a\n  - b\n');
      expect(drag(container, 0, 1, 10, 'bottom')).toBeUndefined();
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe('drag handle element menu', () => {
    it('opens the menu on click, marks the current type, and converts the block', () => {
      const { textareas, last } = setup('Hello\n');
      const handle = screen.getByTestId('block-drag-handle');
      fireEvent.click(handle);

      expect(screen.getByTestId('block-handle-menu')).toBeTruthy();
      expect(screen.getByTestId('block-menu-item-paragraph').getAttribute('aria-checked')).toBe('true');

      fireEvent.click(screen.getByTestId('block-menu-item-heading2'));
      expect(screen.queryByTestId('block-handle-menu')).toBeNull();
      expect(textareas()[0]!.dataset.blockType).toBe('heading2');
      expect(last()).toBe('## Hello\n');
    });

    it('converts a block to a divider with a trailing paragraph', () => {
      const { blocks } = setup('Hello\n');
      fireEvent.click(screen.getByTestId('block-drag-handle'));
      fireEvent.click(screen.getByTestId('block-menu-item-divider'));
      expect(blocks().map((b) => b.dataset.blockType)).toEqual(['divider', 'paragraph']);
    });

    it('deletes a block from the menu and closes on Escape', () => {
      const { textareas, last } = setup('first\n\nsecond\n');
      const handles = screen.getAllByTestId('block-drag-handle');
      fireEvent.click(handles[0]!);
      expect(screen.getByTestId('block-handle-menu')).toBeTruthy();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByTestId('block-handle-menu')).toBeNull();

      fireEvent.click(handles[0]!);
      fireEvent.click(screen.getByTestId('block-menu-delete'));
      expect(textareas().map((t) => t.value)).toEqual(['second']);
      expect(last()).toContain('second');
    });
  });

  describe('selection formatting toolbar', () => {
    function selectRange(el: HTMLTextAreaElement, start: number, end: number) {
      el.focus();
      el.setSelectionRange(start, end);
      fireEvent.select(el);
    }

    it('shows on non-empty text selection and applies inline formatting', () => {
      const { textareas, last } = setup('hello world\n');
      const ta = textareas()[0]!;
      expect(screen.queryByTestId('block-selection-toolbar')).toBeNull();

      selectRange(ta, 6, 11);
      expect(screen.getByTestId('block-selection-toolbar')).toBeTruthy();

      fireEvent.click(screen.getByTestId('selection-format-bold'));
      expect(last()).toBe('hello **world**\n');

      // Toggling bold again unwraps it.
      fireEvent.click(screen.getByTestId('selection-format-bold'));
      expect(last()).toBe('hello world\n');

      fireEvent.click(screen.getByTestId('selection-format-italic'));
      expect(last()).toBe('hello *world*\n');

      // Keeps the inner text selected, so adding inline code nests inside italic.
      fireEvent.click(screen.getByTestId('selection-format-code'));
      expect(last()).toBe('hello *`world`*\n');
    });

    it('applies a hyperlink through the inline URL input', () => {
      const { textareas, last } = setup('read docs\n');
      selectRange(textareas()[0]!, 5, 9);
      fireEvent.click(screen.getByTestId('selection-format-link'));

      const input = screen.getByTestId('selection-link-input');
      fireEvent.change(input, { target: { value: 'example.com' } });
      fireEvent.click(screen.getByTestId('selection-link-apply'));
      expect(last()).toBe('read [docs](https://example.com)\n');
    });

    it('does not show the formatting toolbar inside code blocks', () => {
      const { textareas } = setup('```ts\nconst a = 1;\n```\n');
      selectRange(textareas()[0]!, 0, 5);
      expect(screen.queryByTestId('block-selection-toolbar')).toBeNull();
    });
  });
});
