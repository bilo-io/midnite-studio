import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SiteNav } from './site-nav';
import { navSectionsFor } from '../sections/registry';
import { resetSiteModeForTests } from '../site-mode';

/** The nav starts in Apps mode, and its anchors are that mode's. */
const NAV_SECTIONS = navSectionsFor('apps');
import {
  FakeIntersectionObserver,
  installFakeIntersectionObserver,
  latestObserver,
  restoreRects,
} from '../test-support/fake-intersection-observer';

/**
 * The nav on its own is not a page — so the sections it spies on have to be put
 * in the document beside it, which is what the landing page does for real.
 */
const withSections = (nav: React.ReactNode) => (
  <>
    {nav}
    <main>
      {NAV_SECTIONS.map((section) => (
        <section key={section.id} id={section.id} />
      ))}
    </main>
  </>
);

const navLinks = () =>
  Array.from(screen.getByRole('navigation', { name: 'Sections' }).querySelectorAll('a'));

/** The section anchors, without the page links (`Apps`) that sit before them. */
const sectionLinks = () => navLinks().filter((link) => link.getAttribute('href')?.includes('#'));

const currentLinks = () =>
  sectionLinks().filter((link) => link.getAttribute('aria-current') === 'location');

describe('SiteNav', () => {
  beforeEach(() => {
    installFakeIntersectionObserver({});
  });

  afterEach(() => {
    restoreRects();
    window.localStorage.clear();
    resetSiteModeForTests();
    window.location.hash = '';
  });

  it('links Sign in and Create account to the Midnyte Account server (Phase 156 Theme D)', () => {
    render(<SiteNav />);
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('https://account.midnyte.studio/login');
    expect(screen.getByRole('link', { name: 'Create account' }).getAttribute('href')).toBe(
      'https://account.midnyte.studio/signup',
    );
  });

  it('renders one anchor per nav: true registry entry, in order', () => {
    render(<SiteNav />);
    expect(sectionLinks().map((a) => a.textContent)).toEqual(NAV_SECTIONS.map((s) => s.label));
    expect(sectionLinks().map((a) => a.getAttribute('href'))).toEqual(
      NAV_SECTIONS.map((s) => `/#${s.id}`),
    );
  });

  it('links the Apps page first, and marks it current only on that page', () => {
    const { unmount } = render(<SiteNav />);
    expect(navLinks()[0]?.textContent).toBe('Apps');
    expect(navLinks()[0]?.getAttribute('href')).toBe('/apps/');
    expect(navLinks()[0]?.getAttribute('aria-current')).toBeNull();
    unmount();

    render(<SiteNav offLanding current="apps" />);
    expect(screen.getByRole('link', { name: 'Apps' }).getAttribute('aria-current')).toBe('page');
  });

  it('offers Get Access, and links it to the early access section', () => {
    render(<SiteNav />);
    const link = screen.getByRole('link', { name: 'Get Access' });
    expect(link).toHaveProperty('hash', '#early-access');
  });

  it('does not offer links to the hidden pricing or download pages', () => {
    render(<SiteNav />);
    expect(screen.queryByRole('link', { name: 'Pricing' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Download' })).toBeNull();
  });

  it('marks nothing current before a section reaches the band', () => {
    render(withSections(<SiteNav />));
    expect(currentLinks()).toHaveLength(0);
  });

  it('marks exactly one link current, and follows the section in view', () => {
    render(withSections(<SiteNav />));

    latestObserver().emit([{ id: 'launcher', isIntersecting: true }]);
    expect(currentLinks().map((link) => link.textContent)).toEqual(['Launcher']);
    expect(sectionLinks().filter((link) => link.dataset.active === 'true')).toHaveLength(1);

    latestObserver().emit([
      { id: 'launcher', isIntersecting: false },
      { id: 'faq', isIntersecting: true },
    ]);
    expect(currentLinks().map((link) => link.textContent)).toEqual(['FAQ']);
  });

  it('starts on the deep-linked section', () => {
    window.location.hash = '#faq';
    render(withSections(<SiteNav />));
    expect(currentLinks().map((link) => link.textContent)).toEqual(['FAQ']);
  });

  it('marks nothing, and observes nothing, off the landing page', () => {
    window.location.hash = '#faq';
    render(withSections(<SiteNav offLanding />));
    expect(currentLinks()).toHaveLength(0);
    expect(FakeIntersectionObserver.instances).toHaveLength(0);
  });
});
