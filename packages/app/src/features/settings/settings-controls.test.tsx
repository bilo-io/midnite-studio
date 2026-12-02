import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { fixtures } from '../../../test-support/fixtures';
import { renderView } from '../../../test-support/render';
import { LIVE_SETTING_SPECS } from './setting-registry';
import { SettingsView } from './settings-view';

/*
  Phase 114 Theme C — keeps the `data-setting-key` stamps and the registry in step.

  Stays in vitest/jsdom: it reads the DOM the pages render, no layout needed. Each page is
  rendered through the real `SettingsView`, so a control that moved or a spec that was added
  without a stamp fails here rather than as a reveal that finds nothing.
*/

afterEach(cleanup);

const withControl = LIVE_SETTING_SPECS.filter((spec) => spec.page !== null && spec.noControl !== true);
const pages = [...new Set(withControl.map((spec) => spec.page))];
const specKeys = new Set(LIVE_SETTING_SPECS.map((spec) => spec.key));

/** A control the page only draws once something else is on (the optimizer's system caches). */
const UI_STATE = { selectedRepoId: 'repo-1', optimizerEnabled: true };

/** The section a control sits in: an accordion wrapper, or (the Browser page) a card whose own `<h3>` carries the anchor. */
function sectionOf(el: Element): string | null {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const own = node.getAttribute('data-settings-section');
    if (own !== null) return own;
    const heading = node.querySelector(':scope > [data-settings-section]');
    if (heading) return heading.getAttribute('data-settings-section');
  }
  return null;
}

function stampsOn(page: string): Element[] {
  renderView(<SettingsView />, { fixtures, uiState: { ...UI_STATE, settingsPage: page } as never });
  return [...document.querySelectorAll('[data-setting-key]')];
}

describe('settings control stamps', () => {
  for (const page of pages) {
    describe(`${page} page`, () => {
      it('stamps every spec that has a control exactly once', () => {
        const stamps = stampsOn(page as string);
        const counts = new Map<string, number>();
        for (const el of stamps) counts.set(el.getAttribute('data-setting-key')!, (counts.get(el.getAttribute('data-setting-key')!) ?? 0) + 1);
        for (const spec of withControl.filter((s) => s.page === page)) {
          expect(counts.get(spec.key), `${spec.key} on ${page}`).toBe(1);
        }
      });

      it('stamps only keys the registry names, for this page', () => {
        for (const el of stampsOn(page as string)) {
          const key = el.getAttribute('data-setting-key')!;
          expect(specKeys.has(key), `${key} is not a spec`).toBe(true);
          expect(LIVE_SETTING_SPECS.find((s) => s.key === key)?.page, key).toBe(page);
        }
      });

      it("places each stamp inside the section its spec names", () => {
        for (const el of stampsOn(page as string)) {
          const spec = LIVE_SETTING_SPECS.find((s) => s.key === el.getAttribute('data-setting-key'))!;
          if (spec.section === undefined) continue;
          expect(sectionOf(el), spec.key).toBe(spec.section);
        }
      });
    });
  }

  it('leaves a noControl spec unstamped on every page', () => {
    const noControl = new Set(LIVE_SETTING_SPECS.filter((s) => s.noControl === true).map((s) => s.key));
    for (const page of pages) {
      for (const el of stampsOn(page as string)) {
        expect(noControl.has(el.getAttribute('data-setting-key')!), el.getAttribute('data-setting-key')!).toBe(false);
      }
      cleanup();
    }
  });
});
