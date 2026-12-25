import { describe, expect, it } from 'vitest';

import { resourceRefLink } from './domain/resource-ref';
import { studioBrowserLink, studioCaptureLink, studioScienceLink, studioSettingsLink, studioViewLink } from './studio-link';

describe('studio-link', () => {
  it('builds a view link, keeping a tab only next to media', () => {
    expect(studioViewLink('sessions')).toBe('midnite-studio://view?id=sessions');
    expect(studioViewLink('media', 'library')).toBe('midnite-studio://view?id=media&tab=library');
    // A Media tab that moved to the GameDev rail group is spelled as its new home.
    expect(studioViewLink('media', 'game')).toBe('midnite-studio://view?id=game-engine&tab=editor');
    expect(studioViewLink('media', 'sprite')).toBe('midnite-studio://view?id=assets&tab=sprite');
    expect(studioViewLink('assets', 'map')).toBe('midnite-studio://view?id=assets&tab=map');
    expect(studioViewLink('game-engine', 'levels')).toBe('midnite-studio://view?id=game-engine&tab=levels');
    expect(studioViewLink('sessions', 'game')).toBe('midnite-studio://view?id=sessions');
  });

  it('builds a Science link, keeping a notebook only on its own tab', () => {
    expect(studioViewLink('science', 'reference')).toBe('midnite-studio://view?id=science&tab=reference');
    expect(studioScienceLink('notebooks', 'nb-abcdefgh1234')).toBe('midnite-studio://view?id=science&tab=notebooks&notebook=nb-abcdefgh1234');
    expect(studioScienceLink('sim-agents', 'nb-abcdefgh1234')).toBe('midnite-studio://view?id=science&tab=sim-agents');
  });

  it('builds a settings link carrying the page', () => {
    expect(studioSettingsLink('mcp')).toBe('midnite-studio://view?id=settings&page=mcp');
    expect(studioSettingsLink('monitor')).toBe('midnite-studio://view?id=settings&page=monitor');
  });

  it('builds the same browser-tab reveal link resourceRefLink does', () => {
    for (const url of ['https://github.com/bilo-io/midnite-apps', 'https://example.com/a?b=ü&c=1']) {
      expect(studioBrowserLink(url)).toBe(resourceRefLink({ kind: 'browserTab', url }));
    }
  });

  it('builds a capture link carrying only the id', () => {
    expect(studioCaptureLink('cap-20261018-093000-abcdef12')).toBe(
      'midnite-studio://capture?id=cap-20261018-093000-abcdef12',
    );
  });

  it('builds the account handoff link (Phase 156 Theme D)', async () => {
    const { studioAccountLink } = await import('./studio-link');
    expect(studioAccountLink('abc_DEF-123')).toBe('midnite-studio://account?handoff=abc_DEF-123');
  });
});

describe('studioGitLink (Phase 119 Theme F)', () => {
  it('builds the git action with its view', async () => {
    const { studioGitLink } = await import('./studio-link');
    expect(studioGitLink('git-mirrors')).toBe('midnite-studio://git?view=git-mirrors');
    expect(studioGitLink('git-host')).toBe('midnite-studio://git?view=git-host');
  });
});
