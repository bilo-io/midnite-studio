// e2e-capability: computed CSS, pointer drag, real pointer hover
import { expect, test, type Page } from '@playwright/test';

import { fixtures } from '../test-support/fixtures';
import { clickRailLink, installMockBridge, type MockFixtures } from '../test-support/mock-bridge';

/**
 * The Files view (Phase 16): lazy tree, gitignore dimming, and the read-only
 * preview pane — text through the mocked fs bridge, markdown with its
 * source ⇄ rendered toggle, and the binary fallback card.
 */

const filesFixtures: MockFixtures = {
  ...fixtures,
  fsDirs: {
    'repo:': [
      { name: 'src', kind: 'dir', size: 0, isIgnored: false },
      { name: 'docs', kind: 'dir', size: 0, isIgnored: false },
      { name: 'node_modules', kind: 'dir', size: 0, isIgnored: true },
      { name: 'README.md', kind: 'file', size: 120, isIgnored: false },
      { name: 'logo.bin', kind: 'file', size: 2048, isIgnored: false },
      { name: 'shot.png', kind: 'file', size: 4096, isIgnored: false },
      { name: 'fresh.png', kind: 'file', size: 4096, isIgnored: false },
    ],
    'repo:src': [{ name: 'main.ts', kind: 'file', size: 64, isIgnored: false }],
    'repo:docs': [{ name: 'ARCH.md', kind: 'file', size: 80, isIgnored: false }],
  },
  fsFiles: {
    'repo:README.md': {
      kind: 'text',
      content: '# Midnyte\n\nA **git client**. See [the site](https://example.com) and [Architecture doc](docs/ARCH.md).',
      size: 120,
    },
    'repo:docs/ARCH.md': {
      kind: 'text',
      content: '# Architecture\n\nDetails of the architecture. Back to [README](../README.md).',
      size: 80,
    },
    'repo:src/main.ts': { kind: 'text', content: 'const answer = 42;\n', size: 64 },
    'repo:logo.bin': { kind: 'binary', size: 2048 },
  },
  /*
    `shot.png` is modified against HEAD and `fresh.png` is untracked — the two
    sides of the Compare gate. `src/main.ts` is modified too, so a Theme F spec
    can assert the rollup badge on `src` before it's ever expanded. The preview
    reads status for the first two; the tree badges read all three.
  */
  statusEntries: [
    {
      path: 'shot.png',
      origPath: null,
      staged: 'unmodified',
      unstaged: 'modified',
      conflicted: false,
      similarity: null,
    },
    {
      path: 'fresh.png',
      origPath: null,
      staged: 'untracked',
      unstaged: 'untracked',
      conflicted: false,
      similarity: null,
    },
    {
      path: 'src/main.ts',
      origPath: null,
      staged: 'unmodified',
      unstaged: 'modified',
      conflicted: false,
      similarity: null,
    },
  ],
};

async function openFiles(page: Page): Promise<void> {
  await installMockBridge(page, filesFixtures);
  await page.goto('/');
  await clickRailLink(page, 'Explorer');
  await expect(page.getByRole('tree', { name: 'Files' })).toBeVisible();
}

test('markdown renders, toggles source, and navigates internal relative links', async ({ page }) => {
  await openFiles(page);

  // Rendered: the strong tag exists, the literal asterisks don't.
  await expect(page.getByText('git client', { exact: true })).toBeVisible();
  await expect(page.getByText('**git client**')).toHaveCount(0);

  // External link routes through `openInMidnite` (Phase 71 Theme B) — a
  // browser tab under the default in-app preference, not `shell.openExternal`.
  const extLink = page.getByRole('link', { name: 'the site' });
  await expect(extLink).toBeVisible();
  await extLink.click();
  await expect(page.getByRole('tablist', { name: 'Browser tabs' }).getByRole('tab')).toHaveCount(1);
  expect(
    await page.evaluate(
      () => (window as never as { __mstudioExternalUrls: string[] }).__mstudioExternalUrls,
    ),
  ).toHaveLength(0);
  // The browser pane the click just raised covers the file preview underneath
  // it — close it before continuing, the same way a user would. Not before it
  // has finished revealing: `useReveal` mounts it hidden and flips it shown on a
  // later quiet frame, and its Escape layer registers only once shown — an
  // Escape pressed in between is lost, and the pane then fades in over the
  // preview (main run 39070210839, failing all three attempts on a slow runner).
  const pane = page.getByRole('dialog', { name: 'Browser' });
  await expect(pane).toHaveCSS('opacity', '1');
  await page.keyboard.press('Escape');
  await expect(pane).toHaveCount(0);

  // Internal relative link navigates to docs/ARCH.md and expands docs directory in tree
  const archLink = page.getByRole('link', { name: 'Architecture doc' });
  await expect(archLink).toBeVisible();
  await archLink.click();

  // Now preview shows ARCH.md content and docs folder is expanded with ARCH.md selected
  await expect(page.getByText('Details of the architecture.')).toBeVisible();
  await expect(page.getByRole('treeitem', { name: /^ARCH\.md$/ })).toBeVisible();
  await expect(page.getByRole('treeitem', { name: /^ARCH\.md$/ })).toHaveAttribute('aria-selected', 'true');

  // Clicking relative link back to README navigates back to README.md
  const readmeLink = page.getByRole('link', { name: 'README' });
  await expect(readmeLink).toBeVisible();
  await readmeLink.click();

  await expect(page.getByText('git client', { exact: true })).toBeVisible();
  await expect(page.getByRole('treeitem', { name: /^README\.md$/ })).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: 'Source' }).click();
  await expect(page.getByText(/\*\*git client\*\*/)).toBeVisible();
});

test('file viewer toolbar has icon buttons with tooltips for edit, source, and blame', async ({ page }) => {
  await openFiles(page);

  // README.md is open: shows Edit (pen), Source (code), Present as slides, Blame (pointer)
  const editBtn = page.getByRole('button', { name: 'Edit' });
  const sourceBtn = page.getByRole('button', { name: 'Source' });
  const blameBtn = page.getByRole('button', { name: 'Blame' });

  await expect(editBtn).toBeVisible();
  await expect(sourceBtn).toBeVisible();
  await expect(blameBtn).toBeVisible();

  // Hovering edit shows tooltip
  await editBtn.hover();
  await expect(page.getByRole('tooltip', { name: 'Edit' })).toBeVisible();

  // Hovering source shows tooltip
  await sourceBtn.hover();
  await expect(page.getByRole('tooltip', { name: 'Source' })).toBeVisible();

  // Hovering blame shows tooltip
  await blameBtn.hover();
  await expect(page.getByRole('tooltip', { name: 'Blame' })).toBeVisible();

  // Toggling blame activates it
  await blameBtn.click();
  await expect(blameBtn).toHaveAttribute('aria-pressed', 'true');

  // Toggling source switches to source view and updates button label to Rendered
  await sourceBtn.click();
  const renderedBtn = page.getByRole('button', { name: 'Rendered' });
  await expect(renderedBtn).toBeVisible();
  await page.mouse.move(0, 0);
  await renderedBtn.hover();
  await expect(page.getByRole('tooltip', { name: 'Rendered' })).toBeVisible();
});

