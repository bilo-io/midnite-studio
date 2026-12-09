import { useEffect, useState } from 'react';

import { SectionGuide, type GuideStop } from './components/section-guide';
import { SiteNav } from './components/site-nav';
import { useHashLanding } from './hooks/use-hash-landing';
import { useSectionDock } from './hooks/use-section-dock';
import { AppsPage } from './pages/apps/apps-page';
import { DownloadPage } from './pages/download-page';
import { PricingPage } from './pages/pricing-page';
import { PrivacyPage } from './pages/privacy-page';
import { routeFor, workflowSlugFor, type Route } from './routes';
import { SECTIONS, sectionsFor } from './sections/registry';
import { getSiteMode, setSiteMode, useSiteMode, type SiteMode } from './site-mode';
import { WorkflowPage } from './workflows/workflow-page';

/**
 * Each mode's section guide stops: every section in it but the footer,
 * numbered, with the hero as "Top". Built once per mode, so the guide's
 * observer only re-subscribes when the mode actually changes.
 */
const guideStops = (mode: SiteMode): readonly GuideStop[] =>
  sectionsFor(mode)
    .filter((s) => s.id !== 'footer')
    .map((s, i) => ({ id: s.id, label: i === 0 ? 'Top' : `${String(i).padStart(2, '0')} · ${s.label}` }));
const GUIDE_STOPS: Record<SiteMode, readonly GuideStop[]> = { apps: guideStops('apps'), studio: guideStops('studio') };

/**
 * A deep link to a section only one mode shows (`/#studio` while Apps is
 * chosen) switches to that mode first, so the fragment has something to land
 * on. Runs before the first paint, ahead of `useHashLanding`'s scroll.
 */
const modeForHash = (): void => {
  const id = decodeURIComponent(window.location.hash.slice(1));
  const section = SECTIONS.find((s) => s.id === id);
  if (section?.modes && !section.modes.includes(getSiteMode())) setSiteMode(section.modes[0]!);
};

/** The sections that dock and fade: all of them bar the footer, which is a resting place of its own. */
const DOCK_SELECTOR = '.ws-landing > section:not(#footer)';

/**
 * Marks each landing section `is-visible` while it is on screen, and drops the
 * mark when it leaves, so its cascade (`styles/landing.css`) replays every time
 * the reader comes back to it, as on bilo.dev. One observer for the page.
 */
const useSectionVisibility = (mode: SiteMode) => {
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const sections = Array.from(document.querySelectorAll<HTMLElement>('.ws-landing > section'));
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) entry.target.classList.toggle('is-visible', entry.isIntersecting);
      },
      { rootMargin: '0px 0px -12% 0px', threshold: 0 },
    );
    sections.forEach((section) => io.observe(section));
    return () => io.disconnect();
  }, [mode]);
};

/**
 * The landing page: the registry, rendered in order, for the mode the nav's
 * Apps / Studio pill has chosen (`sectionsFor`).
 *
 * That is the contract wave 2 builds on — a section is added by appending to
 * `sections/registry.ts`, never by editing this component. The only other thing
 * here is page-wide scroll behaviour, which every section gets for free.
 */
const Landing = () => {
  // Once, during the first render: a lazy initialiser is the one hook slot that runs before anything mounts.
  useState(modeForHash);
  const mode = useSiteMode();
  // A same-page jump (a nav link, a pasted `#studio`) to the other mode's section: switch, then land on it once rendered.
  useEffect(() => {
    const onHash = () => {
      const before = getSiteMode();
      modeForHash();
      if (getSiteMode() === before) return;
      const id = decodeURIComponent(window.location.hash.slice(1));
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  // The sections only exist once this has rendered, which is why the browser's
  // own fragment scroll misses them — see `useHashLanding`. It runs here rather
  // than in `SiteNav` so it fires after the whole page is committed, and so a
  // deep link works whether or not the nav happens to be on screen.
  useHashLanding();

  // The paginated scroll, after bilo.dev: sections a screen tall that dock under the nav when a
  // scroll the reader made settles, each fading and cascading in as it arrives.
  useEffect(() => {
    document.documentElement.classList.add('ws-dock');
    return () => document.documentElement.classList.remove('ws-dock');
  }, []);
  useSectionDock(DOCK_SELECTOR);
  useSectionVisibility(mode);

  return (
    <>
      <SiteNav />
      <main className="ws-landing">
        {sectionsFor(mode).map(({ id, Component }) => (
          <Component key={id} />
        ))}
      </main>
      <SectionGuide stops={GUIDE_STOPS[mode]} />
    </>
  );
};

/**
 * The site's pages.
 *
 * Each is a real HTML file on disk (`index.html`, `apps/index.html`,
 * `download/index.html`, `pricing/index.html`), so the initial route comes from the URL the server
 * already resolved and no history rewriting is needed — every link between them
 * is a plain `<a>` and a full navigation. `popstate` is still handled, because
 * the browser's Back button after such a navigation can restore this document
 * from the page cache, and a component that only read the path once would then
 * render the wrong page.
 */
export const App = () => {
  // The path, not only the route: two workflow pages share a route, and moving between them
  // (`workflows/nav.tsx` pushes the new path) must still re-render.
  const [path, setPath] = useState(() => (typeof window === 'undefined' ? '/' : window.location.pathname));
  const route: Route = routeFor(path);

  useEffect(() => {
    const onPopState = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  if (route === 'apps') return <AppsPage />;
  if (route === 'download') return <DownloadPage />;
  if (route === 'pricing') return <PricingPage />;
  if (route === 'privacy') return <PrivacyPage />;
  if (route === 'workflow') return <WorkflowPage slug={workflowSlugFor(path) ?? ''} />;
  return <Landing />;
};
