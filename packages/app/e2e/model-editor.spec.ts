// e2e-capability: getBoundingClientRect, pointer drag, canvas/WebGL
import { expect, test, type Locator, type Page } from '@playwright/test';

import { fixtures } from '../test-support/fixtures';
import { clickRailLink, installMockBridge, type MockFixtures } from '../test-support/mock-bridge';

/**
 * Playwright/real-browser: GameDev ▸ Assets ▸ Modeling' 3D editor. jsdom has no WebGL, so
 * every logic path (reducer, undo/redo, inspector fields, save/export through
 * the bridge) is in vitest (`editor-state.test.ts`, `model-tab.bridge.test.tsx`).
 * What only a real browser can prove, and what these tests do:
 *
 *   - a real WebGL context renders the design and re-renders when state
 *     changes (the canvas pixels differ for selection, wireframe, the
 *     orthographic Top camera and x-ray)
 *   - real pointer picking: a click on the canvas is ray-cast against the
 *     meshes and selects the part under it
 *   - a real pointer drag orbits the camera, and "Reset camera" restores it
 */
test.use({ viewport: { width: 1400, height: 900 }, contextOptions: { reducedMotion: 'reduce' } });

const part = (name: string, extra: Record<string, unknown>) => ({
  name,
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
  color: '#3366cc',
  ...extra,
});

const sidecar = JSON.stringify({
  version: 1,
  name: 'robot',
  prompt: 'a tin robot',
  engine: 'ollama:qwen2.5-coder:7b',
  spec: {
    name: 'Tin robot',
    // A big centred body so the middle of the canvas is a guaranteed hit.
    parts: [
      part('body', { shape: 'box', size: [2, 3, 1.4], position: [0, 1.5, 0] }),
      part('head', { shape: 'sphere', radius: 0.7, position: [0, 3.7, 0], color: '#ffcc00' }),
      part('foot', { shape: 'cylinder', radiusTop: 0.4, radiusBottom: 0.4, height: 0.2, position: [0, 0.1, 1.4], color: '#cc3333' }),
    ],
  },
  createdAt: '2026-10-03T00:00:00.000Z',
});

const DATA: MockFixtures = {
  ...fixtures,
  media: { files: { 'model:robots': { 'robot.obj': 'o x', 'robot.mtl': 'x', 'robot.fbx': 'x', 'robot.json': sidecar } } },
};

async function openEditor(page: Page): Promise<Locator> {
  await installMockBridge(page, DATA);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Worktrees' })).toBeVisible({ timeout: 90_000 });
  await expect(async () => {
    await clickRailLink(page, 'Assets');
    await page.getByRole('group', { name: 'Dimension' }).getByRole('button', { name: '3d', exact: true }).click();
    await page.getByRole('tab', { name: 'Subjects' }).click();
    await expect(page.getByRole('tab', { name: 'Subjects', selected: true })).toBeVisible({ timeout: 2000 });
    // Long enough for a loaded CI runner, which can take 20s over this; it passes in about 1s otherwise.
  }).toPass({ timeout: 30_000 });
  const canvas = page.getByTestId('model-canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  // Let the camera frame the model before anything is compared: two consecutive frames match.
  await settled(canvas);
  return canvas;
}

const shot = (canvas: Locator): Promise<Buffer> => canvas.screenshot();

/** Poll until the canvas stops repainting (two consecutive captures are byte-identical). */
async function settled(canvas: Locator): Promise<Buffer> {
  let last = await shot(canvas);
  await expect
    .poll(async () => {
      const next = await shot(canvas);
      const same = Buffer.compare(last, next) === 0;
      last = next;
      return same;
    })
    .toBe(true);
  return last;
}

test('the canvas renders the design and redraws for selection and wireframe', async ({ page }) => {
  const canvas = await openEditor(page);
  const solid = await shot(canvas);
  expect(solid.length).toBeGreaterThan(2000);

  await page.getByRole('list', { name: 'Parts' }).getByRole('button', { name: /body/ }).click();
  await expect.poll(async () => Buffer.compare(solid, await shot(canvas))).not.toBe(0);
  const selected = await settled(canvas);

  await page.getByRole('button', { name: /^Shading:/ }).click();
  await page.getByRole('option', { name: 'Wireframe' }).click();
  await expect.poll(async () => Buffer.compare(selected, await shot(canvas))).not.toBe(0);
  const wire = await settled(canvas);

  // The orthographic Top view and x-ray are real camera / blend changes: both must repaint.
  await page.getByRole('button', { name: /^Shading:/ }).click();
  await page.getByRole('option', { name: 'Solid' }).click();
  await page.getByRole('button', { name: /^Projection:/ }).click();
  await page.getByRole('option', { name: 'Top' }).click();
  await expect.poll(async () => Buffer.compare(wire, await shot(canvas))).not.toBe(0);
  const top = await settled(canvas);
  await page.getByRole('button', { name: /^X-ray/ }).click();
  await expect.poll(async () => Buffer.compare(top, await shot(canvas))).not.toBe(0);
});

test('clicking the model in the canvas picks the part under the pointer', async ({ page }) => {
  const canvas = await openEditor(page);
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole('list', { name: 'Parts' }).getByRole('button', { name: /body/ })).toHaveAttribute('aria-current', 'true');
  // Empty space deselects.
  await page.mouse.click(box.x + 6, box.y + 6);
  await expect(page.getByText(/Select a part/)).toBeVisible();
});

test('dragging orbits the camera and Reset camera brings it back', async ({ page }) => {
  const canvas = await openEditor(page);
  const home = await shot(canvas);
  const box = (await canvas.boundingBox())!;
  // Start in the upper-left area: the floating widgets own the top-centre.
  await page.mouse.move(box.x + box.width * 0.2, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2 + 160, box.y + 140, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => Buffer.compare(home, await shot(canvas))).not.toBe(0);

  await page.getByRole('button', { name: 'Reset camera' }).click();
  await expect.poll(async () => Buffer.compare(home, await shot(canvas))).toBe(0);
});
