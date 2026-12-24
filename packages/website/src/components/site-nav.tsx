import { accountLoginUrl, accountSignupUrl } from '../account-origin';
import { Button } from './button';
import { Container } from './container';
import { Logo } from './logo';
import { ModeToggle } from './mode-toggle';
import { ScrollProgress } from './scroll-progress';
import { ThemeToggle } from './theme-toggle';
import { useActiveSection } from '../hooks/use-active-section';
import { anchorHref, hrefFor, type Route } from '../routes';
import { navSectionsFor } from '../sections/registry';
import { useSiteMode, type SiteMode } from '../site-mode';

export type SiteNavProps = {
  /**
   * `true` on the download page, where the anchor list points back at the
   * landing page rather than at sections of the current one.
   */
  offLanding?: boolean;
  /** The page this nav sits on, when it is one of `PAGE_LINKS`, so its link is marked current. */
  current?: Route;
};

/**
 * Whole pages the nav always links to, ahead of the landing page's anchors.
 * Apps is the one page that is not a section of the landing page, and it is the
 * product, so it leads.
 */
const PAGE_LINKS: readonly { route: Route; label: string }[] = [{ route: 'apps', label: 'Apps' }];

/** No sections to spy on when the nav is not sitting above the landing page. */
const NO_SECTIONS: readonly string[] = [];

/** Each mode's anchors and their ids, built once so the spy's dependency is stable. */
const navFor = (mode: SiteMode) => {
  const sections = navSectionsFor(mode);
  return { sections, ids: sections.map((section) => section.id) as readonly string[] };
};
const NAV_BY_MODE: Record<SiteMode, ReturnType<typeof navFor>> = { apps: navFor('apps'), studio: navFor('studio') };

/**
 * The sticky top bar: the mark, the section anchors, and Get Access.
 *
 * The anchor list is **read from the section registry**, not written here, so a
 * wave-2 agent that adds a section with `nav: true` gets a nav item for free
 * and cannot ship a link to a fragment that does not exist. `anchorHref` builds
 * every one against `import.meta.env.BASE_URL`, which is what makes the same
 * component work on the download page — from there the links are cross-page
 * navigations to `/#features` rather than in-page jumps, and nothing about the
 * markup has to change for that.
 *
 * **The item for the section in view is marked** — `aria-current="location"`
 * plus a rainbow underline and a slow neon breath (`.ws-nav-tab` in
 * `styles/site.css`). `useActiveSection` decides which, from one
 * `IntersectionObserver` over the sections rather than a scroll listener. On the
 * download page it is handed no ids at all, so nothing is current: the links
 * there point at *another page's* fragments, and marking one of them would claim
 * the reader is somewhere they are not.
 *
 * `aria-current="location"` rather than `"page"`: the section is a place within
 * the current page, and `"page"` is the value reserved for the link pointing at
 * the document you are already on — which here is the logo, not a section.
 *
 * Below `md` the anchors are hidden rather than folded into a drawer. There are
 * seven of them, all reachable by scrolling the one page they live on, and a
 * hamburger that opens a list of in-page jumps is a control that costs a tap to
 * do what the scroll gesture already does. Get Access stays visible at every
 * width, because it is the one thing a visitor might have come for.
 *
 * `backdrop-blur` with a translucent background rather than a solid one: the
 * hero's lane graph keeps moving underneath, which is the point of having it.
 */
export const SiteNav = ({ offLanding = false, current }: SiteNavProps) => {
  const mode = useSiteMode();
  const nav = NAV_BY_MODE[mode];
  const active = useActiveSection(offLanding ? NO_SECTIONS : nav.ids);

  return (
    <header className="sticky top-0 z-50 border-b border-line/70 bg-bg/80 backdrop-blur-md">
      <Container className="flex h-16 items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <a
            href={hrefFor('landing')}
            className="rounded-md transition duration-fast hover:opacity-80"
            aria-label={offLanding ? 'Back to the Midnyte home page' : 'Midnyte'}
          >
            <Logo product="" />
          </a>
          <ModeToggle offLanding={offLanding} />
        </div>

        <nav aria-label="Sections" className="hidden lg:block">
          <ul className="flex items-center gap-6">
            {PAGE_LINKS.map((page) => {
              const isCurrent = page.route === current;
              return (
                <li key={page.route}>
                  <a
                    href={hrefFor(page.route)}
                    aria-current={isCurrent ? 'page' : undefined}
                    data-active={isCurrent ? 'true' : 'false'}
                    className="ws-nav-tab text-sm text-fg-muted transition duration-fast hover:text-fg data-[active=true]:text-fg"
                  >
                    {page.label}
                  </a>
                </li>
              );
            })}
            {nav.sections.map((section) => {
              const isActive = section.id === active;
              return (
                <li key={section.id}>
                  <a
                    href={anchorHref(section.id)}
                    aria-current={isActive ? 'location' : undefined}
                    data-active={isActive ? 'true' : 'false'}
                    className="ws-nav-tab text-sm text-fg-muted transition duration-fast hover:text-fg data-[active=true]:text-fg"
                  >
                    {section.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="flex items-center gap-2">
          <ThemeToggle />
          {/* Phase 156 Theme D: the Midnyte Account, hosted on the account server. */}
          <a
            href={accountLoginUrl()}
            className="hidden text-sm text-fg-muted transition duration-fast hover:text-fg sm:inline"
          >
            Sign in
          </a>
          <a
            href={accountSignupUrl()}
            className="hidden text-sm text-fg-muted transition duration-fast hover:text-fg sm:inline"
          >
            Create account
          </a>
          <Button href={anchorHref('early-access')} size="md">
            Get Access
          </Button>
        </div>
      </Container>
      {offLanding ? null : <ScrollProgress />}
    </header>
  );
};
