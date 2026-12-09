import { describe, expect, it } from 'vitest';

import { hrefFor, routeFor, workflowHref, workflowSlugFor } from '../routes';

import { workflows } from './data/agentic-workflows';

/**
 * Each ready workflow is a real page on disk, `agentic-workflows/<slug>/index.html`, since a static
 * host serves only files (see `routes.ts`). `vite.config.ts` builds every folder there, so this
 * holds the folders and the data to one set of slugs, and checks each page's card names its
 * workflow and borrows bilo.dev's card by absolute URL.
 */
const PAGES = import.meta.glob<string>('../../agentic-workflows/*/index.html', {
  eager: true,
  query: '?raw',
  import: 'default',
});

const slugOf = (path: string) => path.split('/').at(-2)!;
const READY = workflows.filter((w) => w.status === 'ready');

const content = (html: string, attr: 'property' | 'name', key: string): string | undefined =>
  new RegExp(`<meta\\s+${attr}="${key}"\\s+content="([^"]*)"`).exec(html)?.[1];

describe('agentic-workflow pages', () => {
  it('has a page for every ready workflow, and none for anything else', () => {
    expect(Object.keys(PAGES).map(slugOf).sort()).toEqual(READY.map((w) => w.slug).sort());
  });

  for (const w of READY) {
    const html = PAGES[`../../agentic-workflows/${w.slug}/index.html`] ?? '';
    describe(w.slug, () => {
      it('is titled and described by its own workflow', () => {
        expect(html).toContain(`<title>${w.title} · Agentic Workflows — Midnyte</title>`);
        expect(content(html, 'property', 'og:title')).toBe(w.title);
        expect(content(html, 'name', 'twitter:title')).toBe(w.title);
        expect(content(html, 'property', 'og:url')).toBe(`%SITE_ORIGIN%/agentic-workflows/${w.slug}/`);
      });

      it("points its card at bilo.dev's, by absolute URL, at its real size", () => {
        expect(content(html, 'property', 'og:image')).toBe(`https://bilo.dev/og/${w.slug}.jpg`);
        expect(content(html, 'name', 'twitter:image')).toBe(`https://bilo.dev/og/${w.slug}.jpg`);
        expect(content(html, 'property', 'og:image:width')).toBe('1200');
        expect(content(html, 'property', 'og:image:height')).toBe('630');
      });

      it('routes to the workflow page, and back out to the landing anchor', () => {
        expect(routeFor(workflowHref(w.slug))).toBe('workflow');
        expect(workflowSlugFor(workflowHref(w.slug))).toBe(w.slug);
        expect(workflowSlugFor(workflowHref(w.slug).replace(/\/$/, ''))).toBe(w.slug);
      });
    });
  }

  it('sends an unknown slug, or a deeper path, to the landing page', () => {
    expect(routeFor(workflowHref('no-such-workflow'))).toBe('landing');
    expect(routeFor(`${workflowHref('loop-engineering')}extra/`)).toBe('landing');
    expect(routeFor(workflowHref(''))).toBe('landing');
    expect(hrefFor('landing')).toBe('/');
  });
});
