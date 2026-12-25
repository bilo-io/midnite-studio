import { expect, test, type Page } from '@playwright/test';

import { clickRailLink, fixtures, installMockBridge, prepareForVisualCapture } from '../shots-helper';

/**
 * Phase 86 Theme G/H — the Notes page's content pane in Markdown (Monaco) mode.
 * Notes now opens the Notion block editor by default and Preview mode has been
 * removed, so this spec switches to Markdown before verifying Monaco paints
 * real content.
 */
async function openNoteInEditor(page: Page): Promise<void> {
  await installMockBridge(page, fixtures);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Worktrees' })).toBeVisible();
  await clickRailLink(page, 'Notes');

  const composer = page.getByTestId('notes-composer');
  await composer.fill('## Ship the write queue fix\n\nSerialise per repo, not per worktree.');
  await composer.press('Enter');

  // The composer auto-selects the just-created note into the block editor by default.
  await expect(page.getByTestId('note-block-editor')).toBeVisible();

  // Switch to Markdown (Monaco) mode to capture the editor baseline.
  await page.getByRole('button', { name: 'Markdown' }).click();
  await expect(page.getByTestId('notes-content-pane').locator('.monaco-editor .view-lines')).toContainText(
    'Ship the write queue fix',
  );
}

test('the Notes content pane, editing in Monaco', async ({ page }) => {
  await openNoteInEditor(page);
  await prepareForVisualCapture(page);
  // Monaco blinks its caret from a timer, which neither reduced motion nor `animations: 'disabled'` reaches, and the
  // floating FAB overlaps the pane's corner.
  await page.addStyleTag({
    content: '.monaco-editor .cursor, [aria-label="Open quick access panel"] { visibility: hidden !important; }',
  });

  await expect(page.getByTestId('notes-content-pane')).toHaveScreenshot('notes-content-pane-edit.png');
});
