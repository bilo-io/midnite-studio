import { expect, test } from '@playwright/test';

import { fixtures, installMockBridge, type MockFixtures, prepareForVisualCapture, setTheme } from '../shots-helper';

/**
 * The working copy's staged and unstaged lists (Phase 82 Theme D, second slice).
 *
 * Browser capability: appearance. Each change kind has its own letter and colour, and a zero total is
 * greyed where a real one is green or red. The unit suites prove the letters and numbers, never the colours.
 */
const entry = (path: string, over: { staged?: string; unstaged?: string; conflicted?: boolean } = {}) => ({
  path,
  origPath: null,
  staged: over.staged ?? 'unmodified',
  unstaged: over.unstaged ?? 'unmodified',
  conflicted: over.conflicted ?? false,
  similarity: null,
});

const data: MockFixtures = {
  ...fixtures,
  statusEntries: [
    entry('src/graph/lanes.ts', { staged: 'modified' }),
    entry('src/graph/palette.ts', { staged: 'added' }),
    entry('src/legacy.ts', { staged: 'deleted' }),
    entry('src/graph/row.tsx', { unstaged: 'modified' }),
    entry('docs/old-notes.md', { unstaged: 'deleted' }),
    entry('README.md', { unstaged: 'untracked' }),
  ],
  statusCounts: {
    'staged:src/graph/lanes.ts': { insertions: 128, deletions: 41 },
    'staged:src/graph/palette.ts': { insertions: 36, deletions: 0 },
    'staged:src/legacy.ts': { insertions: 0, deletions: 212 },
    'unstaged:src/graph/row.tsx': { insertions: 5, deletions: 2 },
    'unstaged:docs/old-notes.md': { insertions: 0, deletions: 18 },
    'unstaged:README.md': { insertions: 7, deletions: 0 },
  },
};

for (const theme of ['light', 'dark'] as const) {
  test(`staged and unstaged changes, one of each kind (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await installMockBridge(page, data);
    await page.goto('/');
    await page.getByTestId('uncommitted-row').click();
    const panel = page.getByRole('region', { name: 'Working copy changes' });
    await expect(panel.getByText('README.md').first()).toBeVisible();
    if (theme === 'dark') await setTheme(page, 'dark');
    await prepareForVisualCapture(page);
    await page.mouse.move(0, 0);
    await expect(panel).toHaveScreenshot(`changes-panel-${theme}.png`);
  });
}
