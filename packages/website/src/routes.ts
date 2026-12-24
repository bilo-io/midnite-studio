/**
 * The site's pages, and how a URL becomes one.
 *
 * There is no router dependency here on purpose. Four static pages need a
 * comparison, not a route table, and the deployment shape does the rest: each
 * page is a real HTML file (`index.html`, `apps/index.html`,
 * `download/index.html`, `pricing/index.html`, `privacy/index.html`, one
 * `agentic-workflows/<slug>/index.html` per workflow), so any static host serves a deep link directly and no
 * client-side history rewriting has to exist. What this module does is (a) tell
 * the already-loaded page which one it is, and (b) build hrefs that survive
 * whatever `base` prefix the deployed site carries — see the note on `base` in
 * `vite.config.ts`.
 */

import { workflowBySlug } from './workflows/data/agentic-workflows';

export type Route = 'landing' | 'apps' | 'download' | 'pricing' | 'privacy' | 'workflow';

/** Where the agentic-workflow pages live: `/agentic-workflows/<slug>/`, as on bilo.dev. */
const WORKFLOWS_DIR = 'agentic-workflows';

/**
 * `import.meta.env.BASE_URL` always ends in `/` (Vite normalises it), so this
 * is `/` locally, and whatever prefix the deploy set — `/` from a domain root,
 * `/midnite-apps/midnite-studio/` from a per-app directory.
 */
const baseUrl = (): string => import.meta.env.BASE_URL;

/** Strip the deployment prefix, leaving a path to compare against. */
const withoutBase = (pathname: string): string => {
  const base = baseUrl();
  const rest = pathname.startsWith(base) ? pathname.slice(base.length) : pathname.replace(/^\//, '');
  return rest.replace(/\/+$/, '');
};

/**
 * Which page is this? Anything that is not the download path is the landing
 * page, including an unknown path: a 404 that renders the product beats a 404
 * that renders an error, and a static tree has no way to give us a real one
 * anyway.
 */
export const routeFor = (pathname: string): Route => {
  const rest = withoutBase(pathname);
  if (rest === 'apps') return 'apps';
  if (rest === 'download') return 'download';
  if (rest === 'pricing') return 'pricing';
  if (rest === 'privacy') return 'privacy';
  if (workflowSlugFor(pathname)) return 'workflow';
  return 'landing';
};

/**
 * The slug of the ready workflow a path names (`/agentic-workflows/loop-engineering/`), or `null`.
 * An unknown or pending slug is `null`, so its path falls back to the landing page like any other.
 */
export const workflowSlugFor = (pathname: string): string | null => {
  const [dir, slug, ...more] = withoutBase(pathname).split('/');
  if (dir !== WORKFLOWS_DIR || !slug || more.length) return null;
  const workflow = workflowBySlug(slug.toLowerCase());
  return workflow?.status === 'ready' ? workflow.slug : null;
};

/** A base-aware href for one workflow's page; `workflowHref('')` is the folder they share. */
export const workflowHref = (slug: string): string =>
  slug ? `${baseUrl()}${WORKFLOWS_DIR}/${slug}/` : `${baseUrl()}${WORKFLOWS_DIR}/`;

/** A base-aware href for one of the pages. */
export const hrefFor = (route: Route): string => {
  if (route === 'apps') return `${baseUrl()}apps/`;
  if (route === 'download') return `${baseUrl()}download/`;
  if (route === 'pricing') return `${baseUrl()}pricing/`;
  if (route === 'privacy') return `${baseUrl()}privacy/`;
  return baseUrl();
};

/** A base-aware href for one app's slide on the Apps page (`/apps/#gamedev`). */
export const appHref = (id: string): string => `${hrefFor('apps')}#${id}`;

/** A base-aware href for an on-page anchor, usable from either page. */
export const anchorHref = (id: string): string => `${baseUrl()}#${id}`;

/** A base-aware URL for a file under `public/`. */
export const assetHref = (path: string): string => `${baseUrl()}${path.replace(/^\//, '')}`;
