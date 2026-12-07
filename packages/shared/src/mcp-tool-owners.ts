import { MCP_TOOL_IDS, type McpToolId } from './mcp';
import type { FeatureManifest } from './domain/feature-manifest';
import { PLACEMENT_APP_IDS, type PlacementAppId, type PlacementLayer } from './domain/placement';

/**
 * Which app owns each MCP tool, and so which tools `tools/list` offers for a
 * given set of installed apps (Phase 113 Theme D).
 *
 * The suite runs ONE `midnite` MCP server (`MCP_SERVER_NAME`) whatever apps
 * are installed, but its tool list is the union of what the installed apps
 * contribute: a tool whose app is not installed is not listed. Studio is the
 * superset build — every app installed — so its list is exactly
 * `MCP_TOOL_IDS`, unchanged from before the split (`mcp-tool-owners.test.ts`
 * pins that).
 *
 * Two sources of ownership, in this order:
 * 1. A feature manifest's `mcpTools` (`FeatureManifest`, e.g. the optimizer
 *    template in `packages/features/optimizer`) — the owner is the manifest's
 *    `owner`. This is where a tool lives once its feature is extracted.
 * 2. {@link defaultMcpToolOwner} (the forge tools are Agents' since Phase 124 Theme G — Coder is a module of
 *    it), for every tool whose feature has not
 *    been extracted into a package yet — now only the forge and workflow-gate tools. The `music_*`
 *    tools left this table for Media ▸ Audio's manifest (Phase 113 Theme Q), owner `creator`, and
 *    GameDev's media tools for the Model, Sprite, Terrain, Map and Game manifests (Theme S).
 *
 * Every consumer that lists tools passes the manifests — the server (`desktop/src/main/mcp/
 * tool-manifests.ts`), the stdio shim and the Tools pages — because a tool no manifest claims and
 * the table does not name is a `frame` tool, which is always listed.
 *
 * Lives in `shared`, not the runtime, because the MCP stdio shim answers
 * `tools/list` under plain `node` and may import nothing else; the runtime
 * (`packages/runtime/src/mcp/`) owns the injected "what is installed" seam
 * that feeds it.
 */

/** Whether an app is installed. Injected: Studio passes {@link ALL_APPS_INSTALLED}. */
export type IsAppInstalled = (app: PlacementAppId) => boolean;

/** Studio = every app installed. */
export const ALL_APPS_INSTALLED: IsAppInstalled = () => true;

/** The predicate for an explicit set of installed app ids. */
export function installedSet(apps: Iterable<PlacementAppId>): IsAppInstalled {
  const set = new Set<PlacementAppId>(apps);
  return (app) => set.has(app);
}

/**
 * The owner of a tool no manifest claims yet. `frame` tools (repo, git read,
 * UI steering, the companion) belong to every app and are always listed.
 * Media's tools are not named here any more: Audio's `music_*` tools are Creator's and the
 * `model_*`, `game_*`, `terrain_*`, `sprite_*`, `map_*`, `tileset_generate` and `background_generate`
 * tools are GameDev's (Phase 113 Theme S), each declared by its own feature manifest's `mcpTools`. A
 * caller that does not pass those manifests would see them as `frame` tools — always listed — which
 * is why every consumer passes them (`desktop/src/main/mcp/tool-manifests.ts`).
 */
export function defaultMcpToolOwner(id: McpToolId): PlacementLayer {
  if (id.startsWith('forge.')) return 'agents';
  if (id.startsWith('workflow_')) return 'agents';
  // Midnite Startup's own tools (Phase 153 Theme C); its manifest says the same, this keeps a caller without it right.
  if (id.startsWith('startup_')) return 'startup';
  // repo.*, status.*, graph.*, diff.*, branch.*, ui.*, companion_*
  return 'frame';
}

/** Tool id → owner, with manifest contributions taking precedence over the default table. */
export function mcpToolOwner(id: McpToolId, manifests: readonly Pick<FeatureManifest, 'owner' | 'mcpTools'>[] = []): PlacementLayer {
  for (const manifest of manifests) {
    if (manifest.mcpTools.includes(id)) return manifest.owner;
  }
  return defaultMcpToolOwner(id);
}

/**
 * Apps that serve their tools from a socket of their own (Phase 153 Theme B/C) rather than Studio's. Studio's
 * list never carries their tools — the `midnite` shim adds them while that app runs, and only an app that is
 * running (and consented) can answer a call — so a tool listed here is not Studio's to offer.
 */
export const SUITE_SERVED_APPS: readonly PlacementAppId[] = ['startup'];

/**
 * The tool ids to list: a frame tool always, an app's tool only when that app
 * is installed. Order is `MCP_TOOL_IDS`'s, so Studio's list is byte-identical
 * to the pre-split one. The tools of a {@link SUITE_SERVED_APPS} app are left out
 * unless `includeSuiteServed` is set (a registry view, not a listing).
 */
export function listMcpToolIds(
  isInstalled: IsAppInstalled,
  manifests: readonly Pick<FeatureManifest, 'owner' | 'mcpTools'>[] = [],
  opts: { includeSuiteServed?: boolean } = {},
): McpToolId[] {
  return MCP_TOOL_IDS.filter((id) => {
    const owner = mcpToolOwner(id, manifests);
    if (!opts.includeSuiteServed && SUITE_SERVED_APPS.includes(owner as PlacementAppId)) return false;
    return owner === 'frame' || isInstalled(owner);
  });
}

/** Every app that owns at least one default-table tool — for tests and docs. */
export const MCP_TOOL_OWNING_APPS: readonly PlacementAppId[] = PLACEMENT_APP_IDS.filter((app) =>
  MCP_TOOL_IDS.some((id) => defaultMcpToolOwner(id) === app),
);
