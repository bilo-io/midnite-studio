import { PAGE_WINDOW_ROLES } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import { AGENT_NAV_ITEMS } from './nav-groups';
import { PAGE_ROLE_TITLE } from './page-detach-mark';

// Source scan (raw imports): rendering all four heavy views here would need a
// bridge mock apiece for a one-line assertion.
const SOURCES = import.meta.glob<string>(
  [
    // The Agents page (Phase 154).
    '../../../features/agent-profiles/renderer/agents-view.tsx',
    '../../../features/councils/renderer/councils-view.tsx',
    // Workflows moved into its feature package (Phase 113 Theme N).
    '../../../features/workflows/renderer/workflow-list.tsx',
    '../../../features/media-core/renderer/media-shell.tsx',
    // Models moved into its feature package (Phase 113 Theme N).
    '../../../features/models/renderer/models-view.tsx',
    // The Prompt Lab (Phase 110 Theme D).
    '../../../features/prompts/renderer/lab/prompts-view.tsx',
    // Chats joined the Agents group when the rail regrouped by app category.
    '../../../features/chats/renderer/chats-explorer.tsx',
  ],
  { query: '?raw', import: 'default', eager: true },
);
const allSource = Object.values(SOURCES).join('\n');

describe('Agents rail views are detachable', () => {
  for (const { view } of AGENT_NAV_ITEMS) {
    it(`${view} is a page role, titled, and renders PageDetachMark`, () => {
      expect(PAGE_WINDOW_ROLES as readonly string[]).toContain(view);
      expect(PAGE_ROLE_TITLE).toHaveProperty(view);
      // A page may pass more props after the role (Agents passes its unsaved-edits guard, #1697).
      expect(allSource).toMatch(new RegExp(`<PageDetachMark role="${view}"[ />]`));
    });
  }
});
