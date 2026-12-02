/**
 * An axe-style rule check for the level editor's panels (Phase 145 Theme G). jsdom has no layout, so the rules
 * that need it (contrast, target size) are out of reach; these are the structural ones a panel can get wrong:
 * names, roles, focus and id references. Test support only: nothing in the product imports it.
 */
export type A11yViolation = { rule: string; node: string };

const ROLES = new Set([
  'alert', 'alertdialog', 'application', 'button', 'checkbox', 'combobox', 'complementary', 'dialog', 'group', 'img', 'link', 'list', 'listbox',
  'listitem', 'menu', 'menubar', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'navigation', 'none', 'option', 'presentation', 'progressbar',
  'radio', 'radiogroup', 'region', 'separator', 'slider', 'spinbutton', 'status', 'switch', 'tab', 'tablist', 'tabpanel', 'textbox', 'toolbar',
  'tooltip', 'tree', 'treeitem', 'grid', 'row', 'cell', 'gridcell', 'columnheader', 'rowheader', 'table', 'heading', 'form', 'search', 'log', 'meter',
]);
/** Roles that are widgets: an element carrying one that is not natively focusable needs a tabindex. */
const WIDGET_ROLES = new Set(['button', 'checkbox', 'link', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'radio', 'slider', 'spinbutton', 'switch', 'tab', 'textbox', 'treeitem', 'combobox']);
/** Roles whose name is required. */
const NAMED_ROLES = new Set([...WIDGET_ROLES, 'dialog', 'alertdialog', 'region', 'radiogroup', 'listbox', 'toolbar', 'application', 'img', 'tablist']);
const FOCUSABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex], [contenteditable="true"]';

const describe = (el: Element): string => {
  const id = el.id ? `#${el.id}` : '';
  const testId = el.getAttribute('data-testid');
  const text = (el.textContent ?? '').trim().slice(0, 30);
  return `<${el.tagName.toLowerCase()}${id}${testId ? ` data-testid=${testId}` : ''}>${text ? ` "${text}"` : ''}`;
};

const hidden = (el: Element): boolean => el.closest('[aria-hidden="true"], [hidden]') !== null;

function nameOf(el: Element, root: ParentNode): string {
  const label = el.getAttribute('aria-label')?.trim();
  if (label) return label;
  const by = el.getAttribute('aria-labelledby');
  if (by) {
    const text = by.split(/\s+/).map((id) => root.querySelector(`#${CSS.escape(id)}`)?.textContent ?? '').join(' ').trim();
    if (text) return text;
  }
  const id = el.getAttribute('id');
  if (id) {
    const own = root.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (own?.textContent?.trim()) return own.textContent.trim();
  }
  const wrap = el.closest('label');
  if (wrap && wrap !== el) {
    const clone = wrap.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('input, select, textarea').forEach((n) => n.remove());
    if (clone.textContent?.trim()) return clone.textContent.trim();
  }
  if (el.tagName === 'IMG') return el.getAttribute('alt')?.trim() ?? '';
  const title = el.getAttribute('title')?.trim();
  const text = (el.textContent ?? '').trim();
  if (el.tagName === 'BUTTON' || el.tagName === 'A' || el.tagName === 'SUMMARY' || el.getAttribute('role')) {
    if (text) return text;
    const img = el.querySelector('img[alt], svg[aria-label], [aria-label]');
    if (img) return (img.getAttribute('alt') ?? img.getAttribute('aria-label') ?? '').trim();
  }
  if (el.tagName === 'OPTION') return text;
  return title ?? '';
}

function roleOf(el: Element): string | null {
  const explicit = el.getAttribute('role');
  if (explicit) return explicit.split(/\s+/)[0] ?? null;
  switch (el.tagName) {
    case 'BUTTON': return 'button';
    case 'A': return el.hasAttribute('href') ? 'link' : null;
    case 'SELECT': return 'combobox';
    case 'TEXTAREA': return 'textbox';
    case 'INPUT': {
      const type = (el.getAttribute('type') ?? 'text').toLowerCase();
      if (type === 'hidden') return null;
      if (type === 'checkbox') return 'checkbox';
      if (type === 'radio') return 'radio';
      if (type === 'range') return 'slider';
      if (type === 'number') return 'spinbutton';
      if (type === 'button' || type === 'submit') return 'button';
      return 'textbox';
    }
    default: return null;
  }
}

/** Run every rule over `root`; an empty list is a pass. */
export function checkA11y(root: ParentNode = document.body): A11yViolation[] {
  const out: A11yViolation[] = [];
  const add = (rule: string, el: Element): void => void out.push({ rule, node: describe(el) });
  const all = [...root.querySelectorAll('*')];

  for (const el of all) {
    if (hidden(el)) continue;
    const role = roleOf(el);
    const explicit = el.getAttribute('role');
    if (explicit && !explicit.split(/\s+/).some((r) => ROLES.has(r))) add('aria-valid-role', el);
    if (role && NAMED_ROLES.has(role) && !nameOf(el, root)) add('accessible-name', el);
    if (el.tagName === 'IMG' && !el.hasAttribute('alt') && explicit !== 'presentation' && explicit !== 'none') add('image-alt', el);
    const tab = el.getAttribute('tabindex');
    if (tab !== null && Number(tab) > 0) add('tabindex-positive', el);
    if (explicit && WIDGET_ROLES.has(explicit) && !el.matches(FOCUSABLE) && el.getAttribute('aria-disabled') !== 'true') add('widget-focusable', el);
    if (explicit === 'radio' && !el.closest('[role="radiogroup"]')) add('radio-in-group', el);
    if (explicit === 'tab' && !el.closest('[role="tablist"]')) add('tab-in-tablist', el);
    for (const attr of ['aria-labelledby', 'aria-describedby']) {
      for (const id of (el.getAttribute(attr) ?? '').split(/\s+/).filter(Boolean)) if (!root.querySelector(`#${CSS.escape(id)}`)) add(`${attr}-resolves`, el);
    }
    if (el.tagName === 'CANVAS' && !nameOf(el, root)) add('canvas-name', el);
  }
  const seen = new Set<string>();
  for (const el of all) {
    if (!el.id) continue;
    if (seen.has(el.id)) add('duplicate-id', el);
    seen.add(el.id);
  }
  for (const hiddenRoot of root.querySelectorAll('[aria-hidden="true"]')) {
    if (hiddenRoot.matches(FOCUSABLE) && hiddenRoot.getAttribute('tabindex') !== '-1' && !(hiddenRoot as HTMLInputElement).disabled) add('aria-hidden-focus', hiddenRoot);
    for (const inner of hiddenRoot.querySelectorAll(FOCUSABLE)) if (inner.getAttribute('tabindex') !== '-1' && !(inner as HTMLInputElement).disabled) add('aria-hidden-focus', inner);
  }
  return out;
}

export const formatViolations = (v: readonly A11yViolation[]): string => v.map((x) => `${x.rule}: ${x.node}`).join('\n');
