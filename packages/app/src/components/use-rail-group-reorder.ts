import { useEffect } from 'react';

import { useUiStore } from '../store/ui-store';
import {
  CORE_GROUP_KEY,
  isRailGroupKey,
  moveRailGroup,
  normalizeRailGroupOrder,
  railGroupDropIndex,
} from './nav-groups';

/**
 * Drag-and-drop (and Alt+ArrowUp/Down) reordering of the rail's category accordions.
 *
 * `@bilo-io/shell`'s `AppFrame` renders the section headers itself and has no reorder API, so this works on
 * the markup it does publish — every section header is a `<button aria-controls="nav-section-<key>">`
 * (expanded and collapsed variants alike), the same hook `styles.css` already uses for the category icons —
 * through listeners delegated to the document. Native HTML5 drag-and-drop: the header is made `draggable`
 * as the pointer reaches it, and the whole section (header plus rows) is the drop zone, so a group lands
 * before or after the one under the pointer. A plain click still toggles the accordion. Only the groups
 * move; their rows never do, and Core stays pinned above the separator.
 *
 * Keyboard: with a reorderable header focused, Alt+ArrowUp / Alt+ArrowDown move it one place, and focus
 * follows the header to its new position.
 */
export const RAIL_NAV_SELECTOR = 'nav[aria-label="Views"]';
const HEADER_SELECTOR = '[aria-controls^="nav-section-"]';
const SECTION_PREFIX = 'nav-section-';
const DRAG_MIME = 'application/x-midnite-rail-group';

/** The section key a header (or anything inside one) belongs to, or `null` outside the rail's headers. */
export function railHeaderKey(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  const header = target.closest(HEADER_SELECTOR);
  if (!header || !header.closest(RAIL_NAV_SELECTOR)) return null;
  return header.getAttribute('aria-controls')!.slice(SECTION_PREFIX.length);
}

/** The section container (a direct child of the rail's `<nav>`) under `target`, and its key. */
function railSectionAt(target: EventTarget | null): { el: HTMLElement; key: string } | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest<HTMLElement>(`${RAIL_NAV_SELECTOR} > div`);
  const header = el?.querySelector(`:scope > ${HEADER_SELECTOR}`);
  if (!el || !header) return null;
  return { el, key: header.getAttribute('aria-controls')!.slice(SECTION_PREFIX.length) };
}

function focusHeader(key: string): void {
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(`${RAIL_NAV_SELECTOR} [aria-controls="${SECTION_PREFIX}${key}"]`)?.focus();
  });
}

function setOrder(next: readonly string[]): void {
  useUiStore.getState().setNavGroupOrder(next);
}

export function useRailGroupReorder(): void {
  useEffect(() => {
    let dragKey: string | null = null;
    let marked: HTMLElement | null = null;

    const clearMark = () => {
      marked?.removeAttribute('data-rail-drop');
      marked = null;
    };

    // Arm a reorderable header as the pointer or focus reaches it: `draggable` must be set before mousedown.
    const arm = (event: Event) => {
      const key = railHeaderKey(event.target);
      if (key === null || !isRailGroupKey(key)) return;
      const header = (event.target as Element).closest<HTMLElement>(HEADER_SELECTOR)!;
      if (header.draggable) return;
      header.draggable = true;
      header.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
      header.setAttribute('aria-roledescription', 'reorderable group');
    };

    const onDragStart = (event: DragEvent) => {
      const key = railHeaderKey(event.target);
      if (key === null || !isRailGroupKey(key)) return;
      dragKey = key;
      event.dataTransfer?.setData(DRAG_MIME, key);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
      railSectionAt(event.target)?.el.setAttribute('data-rail-dragging', '');
    };

    const onDragOver = (event: DragEvent) => {
      if (dragKey === null) return;
      const section = railSectionAt(event.target);
      if (!section) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      const rect = section.el.getBoundingClientRect();
      const after = section.key !== CORE_GROUP_KEY && event.clientY > rect.top + rect.height / 2;
      if (marked !== section.el) clearMark();
      marked = section.el;
      section.el.setAttribute('data-rail-drop', section.key === CORE_GROUP_KEY || !after ? 'before' : 'after');
    };

    const onDragEnd = () => {
      dragKey = null;
      clearMark();
      document.querySelectorAll(`${RAIL_NAV_SELECTOR} [data-rail-dragging]`).forEach((el) => el.removeAttribute('data-rail-dragging'));
    };

    const onDrop = (event: DragEvent) => {
      if (dragKey === null) return;
      const section = railSectionAt(event.target);
      if (!section) return;
      event.preventDefault();
      const rect = section.el.getBoundingClientRect();
      const after = event.clientY > rect.top + rect.height / 2;
      const order = useUiStore.getState().navGroupOrder;
      if (section.key !== dragKey) {
        setOrder(moveRailGroup(order, dragKey, railGroupDropIndex(order, dragKey, section.key, after)));
      }
      onDragEnd();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      const key = railHeaderKey(event.target);
      if (key === null || !isRailGroupKey(key)) return;
      event.preventDefault();
      const order = normalizeRailGroupOrder(useUiStore.getState().navGroupOrder);
      // One place among the groups on screen: an empty group has no header, so stepping over it is one press.
      const shown = order.filter((k) => document.querySelector(`${RAIL_NAV_SELECTOR} [aria-controls="${SECTION_PREFIX}${k}"]`));
      const up = event.key === 'ArrowUp';
      const neighbour = shown[shown.indexOf(key) + (up ? -1 : 1)];
      if (neighbour === undefined) return;
      setOrder(moveRailGroup(order, key, railGroupDropIndex(order, key, neighbour, !up)));
      focusHeader(key);
    };

    document.addEventListener('pointerover', arm);
    document.addEventListener('focusin', arm);
    document.addEventListener('dragstart', onDragStart);
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('drop', onDrop);
    document.addEventListener('dragend', onDragEnd);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerover', arm);
      document.removeEventListener('focusin', arm);
      document.removeEventListener('dragstart', onDragStart);
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('drop', onDrop);
      document.removeEventListener('dragend', onDragEnd);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}
