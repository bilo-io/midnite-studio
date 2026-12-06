import { useEffect, useState } from 'react';

import { SectionGuide, type GuideStop } from './components/section-guide';
import { SiteNav } from './components/site-nav';
import { useHashLanding } from './hooks/use-hash-landing';
import { useSectionDock } from './hooks/use-section-dock';
import { AppsPage } from './pages/apps/apps-page';
import { DownloadPage } from './pages/download-page';
import { PricingPage } from './pages/pricing-page';
import { PrivacyPage } from './pages/privacy-page';
import { routeFor, type Route } from './routes';
import { SECTIONS } from './sections/registry';

/** The section guide's stops: every section but the footer, numbered, with the hero as "Top". */
const GUIDE_STOPS: readonly GuideStop[] = SECTIONS.filter((s) => s.id !== 'footer').map((s, i) => ({
  id: s.id,
  label: i === 0 ? 'Top' : `${String(i).padStart(2, '0')} · ${s.label}`,
}));

/** The sections that dock and fade: all of them bar the footer, which is a resting place of its own. */
const DOCK_SELECTOR = '.ws-landing > section:not(#footer)';

/**
 * Marks each landing section `is-visible` while it is on screen, and drops the
 * mark when it leaves, so its cascade (`styles/landing.css`) replays every time
 * the reader comes back to it, as on bilo.dev. One observer for the page.
 */
const useSectionVisibility = () => {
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
  }, []);
};

/**
 * The landing page: the registry, rendered in order.
 *
 * That is the contract wave 2 builds on — a section is added by appending to
 * `sections/registry.ts`, never by editing this component. The only other thing
 * here is page-wide scroll behaviour, which every section gets for free.
 */
const Landing = () => {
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
  useSectionVisibility();

  return (
    <>
      <SiteNav />
      <main className="ws-landing">
        {SECTIONS.map(({ id, Component }) => (
          <Component key={id} />
        ))}
      </main>
      <SectionGuide stops={GUIDE_STOPS} />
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
  const [route, setRoute] = useState<Route>(() =>
    typeof window === 'undefined' ? 'landing' : routeFor(window.location.pathname),
  );

  useEffect(() => {
    const onPopState = () => setRoute(routeFor(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  if (route === 'apps') return <AppsPage />;
  if (route === 'download') return <DownloadPage />;
  if (route === 'pricing') return <PricingPage />;
  if (route === 'privacy') return <PrivacyPage />;
  return <Landing />;
};
