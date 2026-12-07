import { MCP_TOOL_IDS } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import { createMcpToolListing, installedAppsFromIds, studioInstalledApps } from './installed-apps';

/** Startup serves its `startup_*` tools from its own socket (Phase 153 Theme C), so Studio's list leaves them out. */
const STUDIO_TOOL_IDS = MCP_TOOL_IDS.filter((id) => !id.startsWith('startup_'));

describe('createMcpToolListing', () => {
  it("Studio's injected source lists every tool but Startup's, unchanged", () => {
    const listing = createMcpToolListing({ installed: studioInstalledApps });
    expect(listing.list()).toEqual(STUDIO_TOOL_IDS);
    expect(listing.isListed('startup_summary')).toBe(false);
  });

  it('two installed sets give two lists, and an unlisted tool is not served', () => {
    // The Model feature's manifest is what claims `model_list` for GameDev (Phase 113 Theme S); the runtime cannot
    // import a feature, so a stub says the same.
    const manifests = [{ owner: 'gamedev', mcpTools: ['model_list'] }] as const;
    const gamedev = createMcpToolListing({ installed: installedAppsFromIds(['gamedev']), manifests });
    const agents = createMcpToolListing({ installed: installedAppsFromIds(['agents']), manifests });
    expect(gamedev.list()).toContain('model_list');
    expect(gamedev.list()).not.toContain('forge.pulls');
    expect(agents.list()).toContain('forge.pulls');
    expect(agents.list()).not.toContain('model_list');
    expect(gamedev.isListed('model_list')).toBe(true);
    expect(gamedev.isListed('forge.pulls')).toBe(false);
    // Frame tools are in both.
    expect(gamedev.isListed('repo.list') && agents.isListed('repo.list')).toBe(true);
  });

  it('re-reads the source, so an install shows up without a restart', () => {
    let installed: Parameters<typeof installedAppsFromIds>[0] = [];
    // Audio's manifest is what claims `music_list` for Creator; the runtime cannot import a feature, so a stub says the same.
    const manifests = [{ owner: 'creator', mcpTools: ['music_list'] }] as const;
    const listing = createMcpToolListing({ installed: () => installedAppsFromIds(installed)(), manifests });
    expect(listing.isListed('music_list')).toBe(false);
    installed = ['creator'];
    expect(listing.isListed('music_list')).toBe(true);
  });

  it("a manifest's mcpTools follow the manifest's app", () => {
    const manifests = [{ owner: 'cleaner', mcpTools: ['status.get'] }] as const;
    expect(createMcpToolListing({ installed: installedAppsFromIds([]), manifests }).isListed('status.get')).toBe(false);
    expect(createMcpToolListing({ installed: installedAppsFromIds(['cleaner']), manifests }).isListed('status.get')).toBe(
      true,
    );
  });
});
