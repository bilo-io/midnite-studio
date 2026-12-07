import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { navSectionsFor, sectionsFor } from '../sections/registry';
import { getSiteMode, resetSiteModeForTests } from '../site-mode';

import { ModeToggle } from './mode-toggle';

describe('ModeToggle', () => {
  afterEach(() => {
    window.localStorage.clear();
    resetSiteModeForTests();
    vi.restoreAllMocks();
  });

  it('starts on Apps and switches to Studio, remembering the choice', () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<ModeToggle />);
    const apps = screen.getByRole('button', { name: 'Apps' });
    const studio = screen.getByRole('button', { name: 'Studio' });
    expect(apps.getAttribute('aria-pressed')).toBe('true');
    expect(studio.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(studio);
    expect(studio.getAttribute('aria-pressed')).toBe('true');
    expect(getSiteMode()).toBe('studio');
    expect(window.localStorage.getItem('ws-site-mode')).toBe('studio');
    expect(window.scrollTo).toHaveBeenCalled();

    resetSiteModeForTests();
    expect(getSiteMode()).toBe('studio');
  });

  it('reads an unknown stored value as the default', () => {
    window.localStorage.setItem('ws-site-mode', 'coder');
    resetSiteModeForTests();
    expect(getSiteMode()).toBe('apps');
  });
});

describe('sections per mode', () => {
  it('shows the launcher only for Apps and the Studio section only for Studio', () => {
    const ids = (mode: 'apps' | 'studio') => sectionsFor(mode).map((s) => s.id);
    expect(ids('apps')).toContain('launcher');
    expect(ids('apps')).not.toContain('studio');
    expect(ids('studio')).toContain('studio');
    expect(ids('studio')).not.toContain('launcher');
    for (const mode of ['apps', 'studio'] as const) {
      expect(ids(mode)[0]).toBe('hero');
      expect(ids(mode).at(-1)).toBe('footer');
    }
  });

  it('keeps each mode’s nav to that mode’s sections', () => {
    expect(navSectionsFor('studio').map((s) => s.id)).not.toContain('launcher');
    expect(navSectionsFor('apps').map((s) => s.id)).not.toContain('studio');
  });
});
