import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type SetStateAction,
} from 'react';
import { createPortal } from 'react-dom';

import { LuCheck, LuChevronRight } from 'react-icons/lu';

import type { IconComponent } from './icon-button';
import { DismissableScope, useDismissable, type TriggerSource } from './use-dismissable';
import { useFocusTrap } from './use-focus-trap';

/**
 * A renderer-drawn context menu.
 *
 * Deliberately NOT Electron's native `Menu.popup` (docs/INITIAL_PLAN.md): a
 * native menu can't be styled with the design tokens, so it would sit in a
 * themed app looking like it belongs to a different one — and every item would
 * have to round-trip through IPC to reach the state it acts on, which all lives
 * in the renderer.
 */
/** Shared by leaf items and submenu parents. */
type MenuEntryBase = {
  label: string;
  /**
   * Optional glyph ahead of the label.
   *
   * Optional, and deliberately not defaulted: a menu is either iconless or
   * fully iconed, and a lone icon among plain rows reads as one item being
   * singled out. The gutter is only reserved when at least one item in the
   * menu asks for it — see `ContextMenu`.
   */
  icon?: IconComponent;
  /**
   * Inline style for the icon, overriding its default muted tint.
   *
   * Inline is the only route open to it: the one caller is the terminal's `+`
   * menu, painting each agent's `accent`, and an accent is roster data — a
   * user-added agent brings a colour Tailwind has never seen. The same reason
   * `SessionIcon` styles its mark inline rather than by class.
   */
  iconStyle?: CSSProperties;
  /**
   * One line of sub-text under the label, in a smaller and lighter face.
   *
   * Optional per item, like `icon`, and for the same reason: a menu where one
   * row explains itself and the rest do not reads as that row being singled
   * out. A caller either describes every entry of a menu or none of them.
   */
  description?: string;
  disabled?: boolean;
  /** Reason the item is unavailable, shown on hover. */
  disabledReason?: string;
  danger?: boolean;
  /**
   * Extra text a `filterable` menu's search box matches, in addition to
   * `label` — never rendered. Mirrors `MultiSelectOption.keywords`: the repo
   * crumb's switcher puts each repo's absolute path here, so two repos that
   * share a folder name (checked out under different parents) are still
   * distinguishable from the box without printing a path on every row.
   */
  keywords?: string;
  /**
   * A checkable row — `true` draws a trailing check, and either value turns
   * the row into a `menuitemradio`/`menuitemcheckbox` (per `checkKind`)
   * carrying `aria-checked`. Omitted, the row is a plain `menuitem` exactly
   * as before. The account switcher (Phase 90 Theme L) is the first caller:
   * a radio per account, the active one checked, and a checkbox for its
   * hidden-repos toggle.
   */
  checked?: boolean;
  /** `'radio'` for one-of-many rows, `'checkbox'` (default) for a toggle. */
  checkKind?: 'radio' | 'checkbox';
  /**
   * React key for the row, when `label` alone is not unique — two accounts
   * that share a display name across providers, say. Defaults to `label`.
   */
  id?: string;
};

/**
 * A leaf item does something; a submenu parent opens a submenu. Modelling them
 * as separate arms rather than one shape with two optional fields is what makes
 * "a leaf with no action" and "a submenu that also acts on click" both
 * unrepresentable.
 */
export type MenuItem =
  | { type: 'separator' }
  | MenuHeader
  | (MenuEntryBase & { type?: 'item'; onSelect: () => void; submenu?: never })
  | (MenuEntryBase & { type?: 'item'; submenu: MenuItem[]; onSelect?: never });

/**
 * A non-interactive group heading — a delimiter with a label and an optional
 * logo, never selectable. The repo switcher draws its Favourites and
 * workspace groups with it. `iconUrl` wins over `icon` (a workspace's own
 * image), falling back to `icon` if the image fails to load.
 */
export type MenuHeader = {
  type: 'header';
  label: string;
  icon?: IconComponent;
  iconStyle?: CSSProperties;
  iconUrl?: string;
  /** React key, when `label` alone is not unique. */
  id?: string;
};

/** Every actionable arm: neither a separator nor a header. */
export type MenuEntry = Exclude<MenuItem, { type: 'separator' } | { type: 'header' }>;

function isEntry(item: MenuItem): item is MenuEntry {
  return item.type !== 'separator' && item.type !== 'header';
}

/**
 * Filter a menu by `needle`, keeping each header only while a row under it
 * still matches, and dropping separators (a filtered list is one run).
 */
export function filterMenuItems(items: MenuItem[], needle: string): MenuItem[] {
  const out: MenuItem[] = [];
  let pendingHeader: MenuHeader | null = null;
  for (const item of items) {
    if (item.type === 'separator') {
      // A separator closes the header's group: rows after it are not its own.
      pendingHeader = null;
      continue;
    }
    if (item.type === 'header') {
      pendingHeader = item;
      continue;
    }
    const haystack = `${item.label} ${item.keywords ?? ''}`.toLowerCase();
    if (!haystack.includes(needle)) continue;
    if (pendingHeader) {
      out.push(pendingHeader);
      pendingHeader = null;
    }
    out.push(item);
  }
  return out;
}

export type MenuPosition = { x: number; y: number };

/*
  ── The keyboard half of `role="menu"` ───────────────────────────────────────

  The menu has advertised the ARIA menu contract since it was written and
  implemented none of it: a screen reader announced "menu", the user pressed
  Down, and nothing happened. Phase 68 Theme C makes the advertisement true.

  Everything below keys off *indices into the `items` array*, not off DOM
  order or `document.activeElement`. Separators occupy an index and are never
  selectable, disabled rows occupy one and are skipped, and the row that owns
  the roving `tabIndex={0}` is the one whose index matches — so "which row is
  current" has exactly one answer and it is React state, which is what makes
  a submenu's focus and its parent's survive a re-render.

  Opening a menu *from* the keyboard (`Shift+F10`, the Menu key) is a change at
  every `onContextMenu` call site and deliberately not here; this makes an open
  menu operable, which is the half that was broken for someone already on the
  keyboard.
*/

/** A row the keyboard may land on: neither a separator nor a disabled item. */
function isSelectable(item: MenuItem | undefined): item is MenuEntry {
  return item !== undefined && isEntry(item) && item.disabled !== true;
}

function firstSelectable(items: MenuItem[]): number | null {
  const index = items.findIndex(isSelectable);
  return index === -1 ? null : index;
}

function lastSelectable(items: MenuItem[]): number | null {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (isSelectable(items[index])) return index;
  }
  return null;
}

/**
 * The next selectable row in `direction`, wrapping past either end — which is
 * what a menu is expected to do and a list is not.
 *
 * `from === null` means nothing is current yet, so Down starts at the top and
 * Up starts at the bottom. Bounded by `items.length` rather than by a
 * "returned to start" check so an all-disabled menu terminates.
 */
function step(items: MenuItem[], from: number | null, direction: 1 | -1): number | null {
  if (items.length === 0) return null;
  const origin = from ?? (direction === 1 ? -1 : items.length);
  for (let hop = 1; hop <= items.length; hop += 1) {
    const index = (((origin + direction * hop) % items.length) + items.length) % items.length;
    if (isSelectable(items[index])) return index;
  }
  return null;
}

/** The submenu hanging off row `index`, or `null` if that row has none. */
function submenuAt(items: MenuItem[], index: number | null): MenuItem[] | null {
  if (index === null) return null;
  const item = items[index];
  if (item === undefined || !isEntry(item)) return null;
  return item.submenu ?? null;
}

export function ContextMenu({
  position,
  items,
  onClose,
  filterable = false,
  searchPlaceholder = 'Filter…',
  filterThreshold = 6,
  trigger,
}: {
  position: MenuPosition;
  items: MenuItem[];
  onClose: () => void;
  /**
   * The control that opened this menu, when a control did — `null` for a
   * right-click. It counts as inside the menu, so pressing it again toggles
   * the menu shut rather than dismissing and reopening it in one gesture, and
   * it is where Escape and Tab hand focus back to. See `use-dismissable.ts`.
   */
  trigger?: TriggerSource;
  /**
   * Opt-in text filter above the list, autofocused — default off. `openMenu`
   * has 25+ call sites and every one but the breadcrumb's repo switcher opens
   * a short, already-curated list; adding a search box there would be noise,
   * not a feature, so it stays behind this flag rather than becoming the
   * menu's default behaviour.
   */
  filterable?: boolean;
  /** Placeholder for the filter input, shown only while it renders. */
  searchPlaceholder?: string;
  /**
   * Selectable-item count above which the filter box actually renders, for a
   * `filterable` menu. A search box over a handful of rows is one more thing
   * to read before the eye finds the row it wanted; it only earns its place
   * once the list is long enough that typing two or three letters beats
   * scanning. Six is that point for a rail of open repos — the common case
   * (2-4 open repos) never sees the box at all.
   */
  filterThreshold?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [placed, setPlaced] = useState(position);
  const [openSubmenu, setOpenSubmenu] = useState<number | null>(null);
  const [query, setQuery] = useState('');

  /**
   * Whether the filter box actually renders this time — `filterable` opts the
   * menu in, `filterThreshold` decides whether *this* list is long enough to
   * need it.
   */
  const showFilter = filterable && items.filter(isSelectable).length > filterThreshold;

  /**
   * The rows keyboard nav and rendering actually walk. Equal to `items` by
   * reference whenever the box isn't showing or the query is empty, which is
   * what keeps every non-filterable call site's behaviour — and every prior
   * test against `items` — untouched.
   */
  const topItems = useMemo(() => {
    if (!showFilter) return items;
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return filterMenuItems(items, needle);
  }, [items, query, showFilter]);

  /** Which top-level row holds the roving `tabIndex={0}`. */
  const [activeIndex, setActiveIndex] = useState<number | null>(() => firstSelectable(topItems));

  // Re-highlight the first match whenever the filtered set changes shape —
  // typing a character that drops the currently-highlighted row should not
  // leave the highlight pointing at thin air. A no-op for every non-filtering
  // menu, since `topItems` is then always the same reference as `items`.
  useEffect(() => {
    if (!showFilter) return;
    setActiveIndex(firstSelectable(topItems));
  }, [topItems, showFilter]);

  /**
   * Which row of the open submenu holds focus, or `null` for "focus is still at
   * the top level" — which is what a *hover*-opened submenu leaves it as. This
   * one flag is the difference between the pointer's submenu and the keyboard's.
   */
  const [submenuIndex, setSubmenuIndex] = useState<number | null>(null);

  const submenuItems = submenuAt(topItems, openSubmenu);
  /** Focus is inside the submenu, rather than merely near an open one. */
  const inSubmenu = submenuItems !== null && submenuIndex !== null;

  const closeSubmenu = () => {
    setOpenSubmenu(null);
    setSubmenuIndex(null);
  };

  /**
   * One icon anywhere in the menu indents every row, so labels still line up
   * under each other where a separator-divided group happens to be iconless.
   */
  const iconed = topItems.some((item) => isEntry(item) && item.icon !== undefined);

  /**
   * Keep the menu inside the window.
   *
   * A right-click near the bottom-right corner is the common case, not an edge
   * case, and a menu that opens off-screen is simply unusable. `useLayoutEffect`
   * so the correction happens before paint — otherwise the menu visibly jumps.
   */
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const margin = 8;
    setPlaced({
      x: Math.min(position.x, window.innerWidth - rect.width - margin),
      y: Math.min(position.y, window.innerHeight - rect.height - margin),
    });
  }, [position]);

  /*
    Every dismissal rule lives in `useDismissable` — Escape, a `pointerdown`
    outside the menu *and* its submenu, focus leaving, Tab, and the window
    losing focus. What stays here is only what is particular to this menu.

    Escape closes an open submenu first and the menu itself only once there is
    none — one keypress, one surface. That half now falls out of the tree: an
    open `Submenu` is a child node, and the dismissal stack hands Escape to the
    deepest one. Clearing `submenuIndex` alongside (in `closeSubmenu`) is what
    returns focus to the parent row: the row's `focused` prop is `activeIndex
    === index && submenuIndex === null`, so the same state change that
    unmounts the submenu makes the row current again (Phase 68 Theme C).

    A filterable menu adds a step ahead of closing: Escape clears a non-empty
    query first, the two-stage behaviour every filter box on this platform
    already trains a user to expect — the veto `onDismiss` returns.

    The root registration also does the occluder bookkeeping: a loaded browser
    tab's page is an Electron `WebContentsView`, an OS-composited layer that
    paints above the whole renderer window regardless of `z-index` (see
    `use-browser-bounds.ts`), and hiding it while a DOM overlay is up is the
    only way that overlay can appear above it.
  */
  const tree = useDismissable({
    open: true,
    surfaceRef: ref,
    trigger,
    layer: 'menu',
    tab: 'close',
    windowBlur: true,
    onDismiss: (reason) => {
      if (reason === 'escape' && showFilter && query !== '') {
        setQuery('');
        return false;
      }
      onClose();
    },
  });

  /*
    Focus lives inside the menu for as long as it is open.

    Without this, reaching the first item by keyboard meant tabbing through the
    entire rest of the document: the menu is portalled to the end of `<body>`,
    so DOM order puts it after everything. The trap also hands focus back to
    whatever held it when the menu opened — for a right-click, the row that was
    clicked — which is Theme A's restoration arriving here for free.

    The container's `tabIndex={-1}` is what the trap parks focus on when a menu
    happens to have no selectable row at all.

    Declared AFTER `useDismissable`, and the order is load-bearing: React runs
    effect cleanups in declaration order, and the trap's cleanup hands focus
    back to the row outside the menu. Were the trap first, that `focusin`
    would land while the dismissal listeners were still armed and read as
    "focus left" — which under StrictMode's mount/unmount/mount closed every
    right-click menu the instant it opened.
  */
  useFocusTrap(ref, true);

  // A resize moves the anchor out from under a cursor-placed menu; there is
  // no sensible place left to show it.
  useEffect(() => {
    window.addEventListener('resize', onClose);
    return () => window.removeEventListener('resize', onClose);
  }, [onClose]);

  /*
    One handler for both surfaces, on the container the submenu is rendered
    inside — a submenu is a child of its parent row, so its keystrokes bubble
    here and there is no second listener to keep in step.

    Escape is deliberately absent: `useDismiss` owns it on `window` (Phase 62),
    and the two-step "submenu first, then the menu" rule lives in that callback.
    Enter and Space are absent for the same class of reason — focus is on a real
    `<button>`, so the platform already activates it. That stops being true the
    moment a filter box is showing: focus lives in the `<input>` so typing keeps
    reaching it, which means the *row* never has real DOM focus to activate on
    Enter — hence the one case below keyed off the event actually originating on
    the input, which is exactly the set of menus where a button never has focus
    at all.
  */
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const list = inSubmenu && submenuItems ? submenuItems : topItems;
    const current = inSubmenu ? submenuIndex : activeIndex;
    const setCurrent: Dispatch<SetStateAction<number | null>> = inSubmenu
      ? setSubmenuIndex
      : setActiveIndex;
    const fromInput = event.target instanceof HTMLInputElement;

    /** Moving the top-level selection abandons a submenu the pointer opened. */
    const move = (next: number | null) => {
      setCurrent(next);
      if (!inSubmenu) closeSubmenu();
    };

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        move(step(list, current, 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        move(step(list, current, -1));
        break;
      case 'Home':
        // Home/End on the filter input are text-editing keys (caret to start
        // of the query) and never reach a real one otherwise — a row is never
        // itself focused while the box is up.
        if (fromInput) break;
        event.preventDefault();
        move(firstSelectable(list));
        break;
      case 'End':
        if (fromInput) break;
        event.preventDefault();
        move(lastSelectable(list));
        break;
      case 'Enter': {
        // Every other row activates on Enter natively, because it holds real
        // focus and is a `<button>`. The filter input is the one row-adjacent
        // element that is never that button, so it is the one place Enter
        // needs to be read off the keyboard state instead.
        if (!fromInput) break;
        event.preventDefault();
        const row = list[current ?? -1];
        if (!row || !isEntry(row) || row.disabled) break;
        if (row.submenu) {
          setOpenSubmenu(current);
          setSubmenuIndex(firstSelectable(row.submenu));
        } else {
          row.onSelect?.();
          onClose();
        }
        break;
      }
      case 'ArrowRight': {
        if (inSubmenu) break;
        const nested = submenuAt(topItems, activeIndex);
        if (!nested) break;
        event.preventDefault();
        setOpenSubmenu(activeIndex);
        // `null` when every nested row is disabled — focus then stays on the
        // parent, which is more useful than opening a surface nothing can hold.
        setSubmenuIndex(firstSelectable(nested));
        break;
      }
      case 'ArrowLeft':
        if (!inSubmenu) break;
        event.preventDefault();
        closeSubmenu();
        break;
      default:
        break;
    }
  };

  // Portalled to <body> for the reason spelled out in `popover.tsx` and
  // `tooltip.tsx`: any ancestor carrying a `transform` becomes the containing
  // block for `position: fixed` descendants *and* opens a stacking context, so
  // a menu rendered where it was raised from lands at the wrong coordinates and
  // paints under later siblings. This one is placed at the cursor, which makes
  // a shifted containing block especially visible.
  return createPortal(
    <DismissableScope node={tree}>
      <div
        ref={ref}
        role="menu"
        aria-orientation="vertical"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="fixed z-menu min-w-[10rem] max-w-[24rem] gradient-border gradient-border--always rounded-md border border-border bg-popover py-1 text-sm text-popover-foreground shadow-lg outline-none"
        style={{ left: placed.x, top: placed.y }}
      >
        {showFilter ? (
          <div className="border-b border-border px-1.5 pb-1.5">
            <input
              ref={inputRef}
              // Commit-phase, so it wins focus before any row's own
              // focus-on-mount effect runs (see `MenuItemButton`) — the same
              // guarantee `useFocusTrap`'s own tests rely on for an `autoFocus`
              // child, which is why the trap never fights this for the input.
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="h-6 w-full rounded border border-input bg-background px-1.5 text-xs outline-none focus-visible:border-primary"
            />
          </div>
        ) : null}
        {showFilter && topItems.filter(isSelectable).length === 0 ? (
          <p className="px-3 py-1.5 text-xs text-muted-foreground">No matches for "{query}".</p>
        ) : null}
        {topItems.map((item, index) =>
          item.type === 'separator' ? (
            <hr key={`sep-${index}`} className="my-1 border-border" />
          ) : item.type === 'header' ? (
            <MenuHeaderRow key={`hdr-${item.id ?? item.label}`} item={item} first={index === 0} />
          ) : (
            <MenuRow
              key={item.id ?? item.label}
              item={item}
              iconed={iconed}
              open={openSubmenu === index}
              // The row is current only while focus is at the top level; once
              // ArrowRight has moved it into the submenu, the submenu's own row
              // is, and two `tabIndex={0}`s would defeat the point of roving one.
              // While the filter box is showing, real focus stays on the
              // `<input>` instead (see `MenuItemButton`), so this row is never
              // the one `.focus()` is called on — `highlighted` carries the
              // same "this is the current row" fact to its styling instead.
              focused={!showFilter && activeIndex === index && submenuIndex === null}
              highlighted={showFilter && activeIndex === index && submenuIndex === null}
              submenuIndex={openSubmenu === index ? submenuIndex : null}
              onOpenSubmenu={() => {
                // Hover opens the surface but does not move the keyboard into it
                // — the pointer and the keyboard are allowed to be in different
                // places, and yanking focus at every mouse twitch is not a menu.
                setOpenSubmenu('submenu' in item && item.submenu ? index : null);
                setSubmenuIndex(null);
              }}
              onCloseSubmenu={closeSubmenu}
              onClose={onClose}
            />
          ),
        )}
      </div>
    </DismissableScope>,
    document.body,
  );
}

function MenuRow({
  item,
  iconed,
  open,
  focused,
  highlighted = false,
  submenuIndex,
  onOpenSubmenu,
  onCloseSubmenu,
  onClose,
}: {
  item: MenuEntry;
  /** Whether this menu reserves an icon gutter — see `ContextMenu`. */
  iconed: boolean;
  open: boolean;
  /** Holds the roving `tabIndex={0}`, and takes focus when it becomes true. */
  focused: boolean;
  /**
   * The filterable-menu equivalent of `focused`: this is the current row, but
   * real DOM focus stays on the search input rather than moving here — so the
   * highlight is drawn from a style, never from `.focus()`.
   */
  highlighted?: boolean;
  /** Which of this row's submenu rows holds focus; `null` for none of them. */
  submenuIndex: number | null;
  onOpenSubmenu: () => void;
  onCloseSubmenu: () => void;
  onClose: () => void;
}) {
  /**
   * A submenu reserves its own gutter, independently of its parent: the two are
   * separate surfaces, and an iconless submenu hanging off an iconed menu
   * should not inherit an empty indent.
   */
  const subIconed =
    item.submenu?.some((sub) => isEntry(sub) && sub.icon !== undefined) ?? false;

  return (
    <div className="relative" onMouseEnter={onOpenSubmenu}>
      <MenuItemButton
        item={item}
        iconed={iconed}
        // A submenu parent opens on hover and does nothing on click; the type
        // makes "a parent that also acts" unrepresentable, so there is no
        // `onSelect` to call here.
        onSelect={item.submenu ? undefined : () => item.onSelect?.()}
        focused={focused}
        highlighted={highlighted}
        expanded={item.submenu ? open : undefined}
        onClose={onClose}
      />

      {item.submenu && open ? (
        <Submenu
          items={item.submenu}
          iconed={subIconed}
          focusedIndex={submenuIndex}
          onDismiss={onCloseSubmenu}
          onClose={onClose}
        />
      ) : null}
    </div>
  );
}

/**
 * The second surface, hanging off the row that opened it.
 *
 * It wears the same gradient edge as the menu above it. A submenu is a peer
 * surface floating over the app, not a compartment of its parent — it has its
 * own shadow and its own rounded box already — so a plain grey border beside a
 * gradient one read as the second one being unfinished.
 */
function Submenu({
  items,
  iconed,
  focusedIndex,
  onDismiss,
  onClose,
}: {
  items: MenuItem[];
  iconed: boolean;
  /** Index into `items` of the row holding focus; `null` while the pointer owns it. */
  focusedIndex: number | null;
  /** Close just this submenu — Escape's first press. */
  onDismiss: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  /*
    A child node of the menu's tree, so Escape reaches this surface before
    the menu (the stack prefers the deeper of two equal layers) and a click
    in either one counts as inside for both. No `trigger`: the parent row
    takes focus back through its own `focused` prop when `onDismiss` clears
    `submenuIndex`, and it is inside the menu's surface already. A chain-wide
    close (outside click, Tab, blur) reaches the menu's own `onClose` too.
  */
  useDismissable({ open: true, surfaceRef: ref, layer: 'menu', tab: 'close', onDismiss });
  /** Pixels from the parent row's left edge; `null` until measured. */
  const [left, setLeft] = useState<number | null>(null);

  /**
   * Keep the submenu inside the window — the same correction `ContextMenu`
   * makes for itself, and for the same reason: a surface half off-screen is
   * simply unusable. It matters more here than it used to, because a submenu
   * describing its rows is several times the width of one that only labels
   * them, so the edge it used to clear is now well within reach.
   *
   * Three placements in order of preference: to the right of the row, to its
   * left, or flush against the window with the row overlapped. The last is
   * ugly and deliberate — at a narrow enough window there is no side with room
   * for the surface, and overlapping the parent beats hanging off the edge.
   *
   * `useLayoutEffect` so the correction lands before paint, and measured once
   * per opening: the submenu unmounts when the pointer leaves the row.
   */
  useLayoutEffect(() => {
    const el = ref.current;
    const row = el?.parentElement;
    if (!el || !row) return;
    const rowRect = row.getBoundingClientRect();
    const width = el.getBoundingClientRect().width;
    const margin = 8;

    let next = rowRect.width + 1;
    if (rowRect.left + next + width > window.innerWidth - margin) next = -width - 1;
    if (rowRect.left + next < margin) next = margin - rowRect.left;
    setLeft(next);
  }, []);

  return (
    <div
      ref={ref}
      role="menu"
      /*
        `w-max` because an absolutely-positioned box shrinks to fit the space
        its containing block has left — and `left-full` leaves it none, so
        without this the surface collapses to its longest *word* and every
        description wraps into a column four lines deep.

        `left-full` is only the pre-measurement placement; the effect above
        replaces it with a pixel offset before the first paint.
      */
      className={`absolute top-0 w-max min-w-[9rem] max-w-[22rem] gradient-border gradient-border--always rounded-md border border-border bg-popover py-1 shadow-lg ${
        left === null ? 'left-full ml-px' : ''
      }`}
      {...(left === null ? {} : { style: { left } })}
    >
      {items.map((sub, index) =>
        sub.type === 'separator' ? (
          <hr key={`sub-sep-${index}`} className="my-1 border-border" />
        ) : sub.type === 'header' ? (
          <MenuHeaderRow key={`sub-hdr-${sub.id ?? sub.label}`} item={sub} first={index === 0} />
        ) : (
          <MenuItemButton
            key={sub.id ?? sub.label}
            item={sub}
            iconed={iconed}
            onSelect={() => sub.onSelect?.()}
            focused={focusedIndex === index}
            onClose={onClose}
          />
        ),
      )}
    </div>
  );
}

/**
 * One row, drawn identically at both levels.
 *
 * Written once rather than twice because the two copies had already drifted —
 * only the top-level one carried the reserved-gutter spacer — and a row now
 * carries a label, an optional description and an optional chevron, which is
 * three chances for the next drift.
 */
function MenuItemButton({
  item,
  iconed,
  onSelect,
  focused,
  highlighted = false,
  expanded,
  onClose,
}: {
  item: MenuEntry;
  iconed: boolean;
  /** Absent for a submenu parent, which opens on hover instead. */
  onSelect: (() => void) | undefined;
  /** Holds the roving `tabIndex={0}`, and takes focus when it becomes true. */
  focused: boolean;
  /** See `MenuRow` — the filterable-menu stand-in for `focused`'s styling. */
  highlighted?: boolean;
  /** `aria-expanded`, for a submenu parent only; `undefined` on a leaf. */
  expanded?: boolean;
  onClose: () => void;
}) {
  const disabled = item.disabled ?? false;
  const Icon = item.icon;
  const descriptionId = useId();
  const described = item.description !== undefined;
  const buttonRef = useRef<HTMLButtonElement>(null);

  /*
    Focus follows the state, rather than the state following focus. Driving it
    from a prop is what makes "the submenu closed, so the parent row is current
    again" a single state change rather than a second imperative call at every
    place that can close one — Escape, ArrowLeft, and an arrow key that moves
    the top-level selection out from under a hover-opened submenu.

    `preventScroll`, matching every other focus call in the repo: a menu placed
    at the cursor has no business scrolling the view behind it.
  */
  useEffect(() => {
    if (focused) buttonRef.current?.focus({ preventScroll: true });
  }, [focused]);

  const checkable = item.checked !== undefined;
  const role = !checkable
    ? 'menuitem'
    : item.checkKind === 'radio'
      ? 'menuitemradio'
      : 'menuitemcheckbox';

  return (
    <button
      ref={buttonRef}
      type="button"
      role={role}
      {...(checkable ? { 'aria-checked': item.checked } : {})}
      // Roving: exactly one row in the menu is a tab stop, and it is the one
      // the arrow keys have moved to. The rest stay reachable programmatically.
      tabIndex={focused ? 0 : -1}
      {...(expanded === undefined
        ? {}
        : { 'aria-haspopup': 'menu' as const, 'aria-expanded': expanded })}
      disabled={disabled}
      // The reason belongs on the disabled item itself: a greyed-out
      // "Checkout" with no explanation is the most frustrating thing a menu
      // can show.
      title={disabled ? item.disabledReason : undefined}
      /*
        The description is the row's accessible *description*, not part of its
        name: a screen reader announcing "Backlog Task, Pick up the next
        unblocked backlog task and build it" as one name would make every row's
        name a sentence, and `getByRole('menuitem', { name })` would have to
        match one too.
      */
      {...(described ? { 'aria-label': item.label, 'aria-describedby': descriptionId } : {})}
      onClick={() => {
        if (disabled || !onSelect) return;
        onSelect();
        onClose();
      }}
      className={`flex w-full gap-2 px-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        described ? 'items-start py-1.5' : 'items-center py-1'
      } ${item.danger ? 'text-destructive hover:bg-destructive/10' : 'hover:bg-accent'} ${
        highlighted ? 'bg-accent text-foreground' : ''
      }`}
    >
      {iconed ? (
        Icon ? (
          <Icon
            aria-hidden
            // Nudged onto the label's baseline rather than centred against a
            // two-line block, which would leave it floating between the two.
            className={`h-3.5 w-3.5 shrink-0 text-muted-foreground ${described ? 'mt-0.5' : ''}`}
            {...(item.iconStyle ? { style: item.iconStyle } : {})}
          />
        ) : (
          <span aria-hidden className="h-3.5 w-3.5 shrink-0" />
        )
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{item.label}</span>
        {item.description !== undefined ? (
          <span id={descriptionId} className="text-[11px] leading-snug text-muted-foreground">
            {item.description}
          </span>
        ) : null}
      </span>
      {checkable ? (
        // Reserved even when unchecked, so a checked row's label does not
        // sit narrower than its unchecked neighbours.
        item.checked ? (
          <LuCheck
            aria-hidden
            className={`h-3.5 w-3.5 shrink-0 text-primary ${described ? 'mt-0.5' : ''}`}
          />
        ) : (
          <span aria-hidden className="h-3.5 w-3.5 shrink-0" />
        )
      ) : null}
      {item.submenu ? (
        <LuChevronRight
          aria-hidden
          className={`h-3.5 w-3.5 shrink-0 ${described ? 'mt-0.5' : ''}`}
        />
      ) : null}
    </button>
  );
}

/**
 * A group heading: a hairline above (except as the first row), then a small
 * logo and an uppercase label — the same face the repos panel's section
 * headers use, so the two read as one taxonomy.
 */
function MenuHeaderRow({ item, first }: { item: MenuHeader; first: boolean }) {
  const [imgError, setImgError] = useState(false);
  const Icon = item.icon;
  const showImage = item.iconUrl !== undefined && !imgError;
  return (
    <div
      role="presentation"
      data-menu-header=""
      className={`flex items-center gap-1.5 px-3 pb-1 pt-1.5 ${first ? '' : 'mt-1 border-t border-border'}`}
    >
      {showImage ? (
        <img
          src={item.iconUrl}
          alt=""
          onError={() => setImgError(true)}
          className="h-3.5 w-3.5 shrink-0 rounded-sm object-cover"
        />
      ) : Icon ? (
        <Icon aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground" style={item.iconStyle} />
      ) : null}
      <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {item.label}
      </span>
    </div>
  );
}
