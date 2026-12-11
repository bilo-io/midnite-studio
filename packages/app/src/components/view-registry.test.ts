import { describe, expect, it } from 'vitest';

import { VIEW_IDS, type ViewId } from '../store/ui-store';
import { VIEW_COMPONENT } from './view-registry';

/**
 * The two things the record has to keep promising, neither of which the type
 * system can say on its own once the file has compiled.
 *
 * Exhaustiveness IS enforced by `Record<ViewId, ViewEntry>` at build time — so
 * this half is really about `VIEW_IDS`, the runtime list `pathForView`,
 * `viewForPath` and the palette all walk. The type and the array are two
 * different spellings of "every view", and nothing but this test makes them
 * agree.
 */
describe('VIEW_COMPONENT', () => {
  it('has exactly one entry per VIEW_IDS member', () => {
    expect(new Set(Object.keys(VIEW_COMPONENT))).toEqual(new Set(VIEW_IDS));
  });

  it('resolves the books view to the ledger workspace', () => {
    expect(VIEW_IDS).toContain('books');
    expect(VIEW_COMPONENT.books.Component).toBeTruthy();
  });

  it('gives every entry a component', () => {
    for (const view of VIEW_IDS) {
      expect(VIEW_COMPONENT[view].Component, view).toBeTruthy();
    }
  });

  /**
   * The global set, written out — so widening it is a deliberate test change
   * rather than a silent reorder.
   *
   * Ten, not the nine an older comment might suggest: Phase 59 added
   * `optimizer` and Phase 61 added `database` above the `!selectedRepoId`
   * guard in the ternary this record replaced, Phase 67 Theme E added
   * `sessions` once its history spans every repo in one list rather than
   * following the active checkout, Phase 86 Theme E added `notes` — a rail
   * row pinned directly under Dashboard, which would grey out with no repo
   * open otherwise — and Phase 96 Theme C added `models`, an Ollama daemon
   * being a property of the machine rather than of an open checkout.
   * Dropping any of these to repo-scoped here would be a regression disguised
   * as fidelity to a stale list.
   */
  it('marks exactly the repo-independent views global', () => {
    const global = VIEW_IDS.filter((view) => VIEW_COMPONENT[view].global === true);
    expect(new Set(global)).toEqual(
      new Set<ViewId>([
        'landing',
        'settings',
        'councils',
        'workflows',
        'media',
        // GameDev's rail group: the tabs that left Media, global like it.
        'assets',
        'environments',
        'game-engine',
        'science',
        'health',
        'browser',
        'models',
        // Phase 154: custom agents are one user-level file, not a checkout's.
        'agents',
        'optimizer',
        // Phase 113 Theme I: the machine's readouts, not one checkout's.
        'monitor',
        // Phase 113 Theme J: the machine's stored credentials, not one checkout's.
        'vault',
        // Phase 113 Theme K: the machine's screen, not one checkout's.
        'capture',
        // Phase 120 Theme B: the machine's sensors, not one checkout's.
        'vanguard',
        'database',
        'sessions',
        'notes',
        // The Chats page: app-wide storage, each chat remembers its repo.
        'chats',
        // Phase 129: books are files on this computer, not one checkout's.
        'books',
        // The company's Startup workspace is one file on this computer, not one checkout's.
        'startup',
        // Phase 119 Theme C: mirrors and the local forge are machine-wide.
        'git-host',
        // Phase 110 Theme D: the prompt library is the user's; a repo's templates wait for one.
        'prompts',
      ]),
    );
  });

  it('never spells a non-global entry as `global: false`', () => {
    // The flag is `true | undefined` by type, and the point of that is that
    // "needs a repo" is the absence of a claim, not a second claim.
    for (const view of VIEW_IDS) {
      const entry = VIEW_COMPONENT[view];
      expect(entry.global === undefined || entry.global === true, view).toBe(true);
    }
  });

  /**
   * The cascade set, written out — Phase 84 Theme K.5. Graph, Actions,
   * Reviews and Issues each wire `useCascadeReveal` (Theme K.1/K.2) inside
   * their own row renderers; Files does the same per directory listing
   * (Theme K.3); Dashboard cascades its tiles (staggered, not literally
   * top-to-bottom — `react-grid-layout` positions by grid coordinate, not
   * document flow); Projects and Sessions wire cascade on their virtualized
   * table rows and repo group/session rows (Theme K.5). Changes left the set
   * with its view — its file list now cascades inside the graph's panel.
   * Widening or narrowing this set is a deliberate test change, the same reason
   * the `global` set above is spelled out.
   */
  it('marks exactly the views with a wired cascade', () => {
    const cascading = VIEW_IDS.filter((view) => VIEW_COMPONENT[view].cascade === true);
    expect(new Set(cascading)).toEqual(
      new Set<ViewId>([
        'graph',
        'actions',
        'reviews',
        'files',
        'dashboard',
        'tasks',
        'sessions',
      ]),
    );
  });

  it('never spells a non-cascading entry as `cascade: false`', () => {
    for (const view of VIEW_IDS) {
      const entry = VIEW_COMPONENT[view];
      expect(entry.cascade === undefined || entry.cascade === true, view).toBe(true);
    }
  });
});
