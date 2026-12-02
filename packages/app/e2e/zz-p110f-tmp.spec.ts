// e2e-capability: throwaway verification shot (never committed)
import { expect, test } from '@playwright/test';

import { fixtures } from '../test-support/fixtures';
import { installMockBridge, seedUiState } from './shots-helper';

test('p110f compare shot', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await installMockBridge(page, { ...fixtures, ollamaModels: [{ name: 'llama3.1:8b' }, { name: 'qwen2.5-coder:7b' }], chats: { seed: [], reply: 'The change renames `foo` to `bar`.\nIt looks safe.\nConsider a test for the edge case.' } } as never, { reposOpen: false });
  await seedUiState(page, { view: 'prompts' });
  await page.goto('/');
  await page.getByRole('button', { name: 'New template' }).first().click();
  await page.getByTestId('prompt-lab-system').fill('You are a careful code reviewer.');
  await page.getByTestId('prompt-lab-user').fill('Review the rename of foo to bar and say whether it is safe.');
  await page.waitForTimeout(800); // allow-timeout: debounced preview
  await page.screenshot({ path: '/tmp/midnite-shots-p110-f/00-lab.png' });
  await page.getByRole('button', { name: /Compare models/ }).click();
  await page.screenshot({ path: '/tmp/midnite-shots-p110-f/01-picker.png' });
  for (const l of await page.getByRole('group', { name: 'Models to compare' }).locator('label').all()) {
    if (await l.locator('input:not([disabled])').count()) await l.click();
  }
  await page.screenshot({ path: '/tmp/midnite-shots-p110-f/02-selected.png' });
  await page.getByRole('button', { name: /^Run on/ }).click();
  const confirm = page.getByRole('button', { name: 'Send' });
  if (await confirm.isVisible().catch(() => false)) {
    await page.screenshot({ path: '/tmp/midnite-shots-p110-f/03-confirm.png' });
    await confirm.click();
  }
  await expect(page.getByText('Done').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(800); // allow-timeout: let every cell settle for the shot
  await page.screenshot({ path: '/tmp/midnite-shots-p110-f/04-matrix.png', fullPage: true });
});
