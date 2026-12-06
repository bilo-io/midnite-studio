import type { Html, Image, Nodes, Paragraph, Parents, PhrasingContent, Root, RootContent } from 'mdast';

/**
 * Turns raw-HTML `<img>` tags into ordinary markdown images.
 *
 * READMEs often write images as `<img src="docs/x.gif" width="200">`, because markdown's
 * `![]()` cannot set a size, and a GFM table cell cannot hold a block. react-markdown escapes raw
 * HTML, so those tags rendered as literal text. Turning on raw HTML (`rehype-raw`) would let any
 * markup in a repo's docs into the renderer. This plugin is narrower: an `html` node that holds
 * nothing but `<img>` tags (plus the layout wrappers READMEs put around them, which are dropped)
 * becomes `image` nodes. Those images then go through the same jailed `img` override as `![]()`.
 * Any other HTML stays escaped text, as before.
 *
 * Only `src`, `alt`, `title`, `width` and `height` are carried over. A size must be a plain number,
 * optionally `px` or `%`. Every other attribute (`style`, `onerror`, `srcset`…) is ignored.
 */
export function remarkHtmlImages() {
  return (tree: Root) => {
    rewrite(tree);
  };
}

/** Parents whose children are blocks: a lone `<img>` there gets wrapped in a paragraph. */
const FLOW_PARENTS = new Set(['root', 'blockquote', 'listItem', 'footnoteDefinition']);

/** Layout tags READMEs wrap images in. They are dropped, not rendered. */
const WRAPPER_TAG = /<\/?(?:p|a|div|span|picture|source|center|figure)\b[^>]*>/gi;
const BREAK_TAG = /<br\s*\/?>/gi;
const IMG_TAG = /<img\b([^>]*?)\/?>/gi;
const COMMENT = /<!--[\s\S]*?-->/g;
const ATTR = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const SIZE = /^\d+(?:\.\d+)?(?:px|%)?$/;

function rewrite(parent: Parents): void {
  const flow = FLOW_PARENTS.has(parent.type);
  const next: Nodes[] = [];
  let changed = false;
  for (const child of parent.children as Nodes[]) {
    if (child.type === 'html') {
      const replacement = fromHtml(child, flow);
      if (replacement) {
        next.push(...replacement);
        changed = true;
        continue;
      }
    } else if ('children' in child) {
      rewrite(child);
    }
    next.push(child);
  }
  if (changed) (parent as { children: Nodes[] }).children = next;
}

/** The nodes that replace `node`, or `undefined` to leave it as escaped text. */
function fromHtml(node: Html, flow: boolean): Nodes[] | undefined {
  const value = node.value.replace(COMMENT, '');
  const images: Image[] = [];
  const stripped = value
    .replace(IMG_TAG, (_tag, attrs: string) => {
      const image = toImage(attrs);
      if (image) images.push(image);
      return '';
    })
    .replace(WRAPPER_TAG, '')
    .replace(BREAK_TAG, '');
  // Anything left over is markup this plugin does not handle: leave the whole node alone.
  if (stripped.trim().length > 0) return undefined;

  if (!flow) {
    // Inline: a wrapper such as `<a href>` or `</p>` on its own vanishes; a `<br>` stays a break.
    if (images.length === 0) return /<br\s*\/?>/i.test(value) ? [{ type: 'break' }] : [];
    return images;
  }
  if (images.length === 0) return value.trim().length === 0 ? undefined : [];
  const paragraph: Paragraph = { type: 'paragraph', children: images as PhrasingContent[] };
  return [paragraph as RootContent];
}

function toImage(attrs: string): Image | undefined {
  const read = parseAttributes(attrs);
  const src = read.get('src');
  if (!src) return undefined;
  const hProperties: Record<string, string> = {};
  for (const key of ['width', 'height'] as const) {
    const size = read.get(key)?.trim();
    if (size && SIZE.test(size)) hProperties[key] = size;
  }
  const title = read.get('title');
  return {
    type: 'image',
    url: src,
    alt: read.get('alt') ?? null,
    title: title ?? null,
    ...(Object.keys(hProperties).length > 0 ? { data: { hProperties } } : {}),
  };
}

function parseAttributes(attrs: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const match of attrs.matchAll(ATTR)) {
    const name = match[1]?.toLowerCase();
    if (!name || out.has(name)) continue;
    out.set(name, decodeEntities(match[2] ?? match[3] ?? match[4] ?? ''));
  }
  return out;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] === '#') {
      const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[ref.toLowerCase()] ?? whole;
  });
}
