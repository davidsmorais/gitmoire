import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny';
import sharp from 'sharp';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  if (await dialog.waitFor({ timeout: 8_000 }).then(() => true, () => false)) await page.keyboard.press('Escape');
  await page.getByText('~/projects/gitmoire', { exact: true }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Stats', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Replay', exact: true })).toBeEnabled();
});

const canvasHash = (page: import('@playwright/test').Page) =>
  page.getByTestId('replay-canvas').evaluate((el) => (el as HTMLCanvasElement).toDataURL().length);

test('replay plays, scrubs, changes range and exports a GIF at the chosen size', async ({ page }) => {
  test.setTimeout(300_000);
  await page.getByRole('button', { name: 'Replay', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('replay-canvas')).toBeVisible({ timeout: 15_000 });
  await expect(dialog.getByRole('switch', { name: /End with .* stats cards/ })).toBeChecked();
  await expect(dialog.getByTestId('replay-time')).toHaveText(/^0:00 \/ 0:(20|23|26|29)$/);
  await expect(dialog.getByTestId('replay-range-label')).toHaveText('All time');
  await dialog.getByRole('group', { name: 'Range' }).getByRole('button', { name: 'Year to date' }).click();
  await expect(dialog.getByTestId('replay-range-label')).toHaveText(/^\d{1,2} \w+ \d{4} – \d{1,2} \w+ \d{4}$/);
  await dialog.getByRole('group', { name: 'Range' }).getByRole('button', { name: 'All history' }).click();
  await dialog.getByRole('switch', { name: /End with .* stats cards/ }).click();
  await expect(dialog.getByTestId('replay-time')).toHaveText('0:00 / 0:20');

  await dialog.getByRole('button', { name: 'Play replay' }).click();
  await expect(dialog.getByRole('button', { name: 'Pause replay' })).toBeVisible();
  await expect(dialog.getByTestId('replay-time')).not.toHaveText('0:00 / 0:20', { timeout: 5_000 });
  await dialog.getByRole('button', { name: 'Pause replay' }).click();

  const scrub = dialog.getByRole('slider', { name: 'Scrub replay' });
  const before = await canvasHash(page);
  await scrub.fill('450');
  await expect(dialog.getByTestId('replay-time')).toHaveText('0:15 / 0:20');
  await expect.poll(() => canvasHash(page)).not.toBe(before);
  await page.screenshot({ path: 'test-results/replay-scrubbed.png' });

  await dialog.getByRole('group', { name: 'Speed' }).getByRole('button', { name: '4×' }).click();
  await expect(dialog.getByRole('group', { name: 'Speed' }).getByRole('button', { name: '4×' })).toHaveAttribute('aria-pressed', 'true');

  await dialog.getByRole('group', { name: 'Scope' }).getByRole('button', { name: 'This repo' }).click();
  await dialog.getByRole('group', { name: 'Range' }).getByRole('button', { name: 'Commits' }).click();
  await dialog.getByRole('textbox', { name: 'To commit' }).fill('v0.4.0');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog.getByTestId('replay-range-label')).toHaveText('start → v0.4.0');
  await expect(dialog.getByTestId('replay-canvas')).toBeVisible({ timeout: 15_000 });

  await dialog.getByRole('group', { name: 'Length' }).getByRole('button', { name: '10s' }).click();
  await dialog.getByRole('group', { name: 'Size' }).getByRole('button', { name: '1080×1080' }).click();
  await expect(dialog.getByTestId('replay-time')).toContainText('/ 0:10');

  const downloaded = page.waitForEvent('download', { timeout: 180_000 });
  await dialog.getByRole('button', { name: 'Export GIF' }).click();
  await expect(dialog.getByTestId('replay-export-progress')).toBeVisible();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe('gitmoire-replay.gif');
  const gifPath = await download.path();
  if (!gifPath) throw new Error('GIF download has no local path');
  const gif = await sharp(gifPath, { animated: true }).metadata();
  expect(gif.format).toBe('gif');
  expect(gif.width).toBe(1080);
  expect(gif.pageHeight).toBe(1080);
  expect(gif.pages).toBe(150);

  await expect(dialog.getByRole('button', { name: 'Export GIF' })).toBeEnabled();
  const mp4Button = dialog.getByRole('button', { name: 'Export MP4' });
  test.skip(!(await mp4Button.isEnabled()), 'this browser cannot encode H.264');
  await dialog.getByRole('group', { name: 'Size' }).getByRole('button', { name: '1280×720' }).click();
  const mp4Download = page.waitForEvent('download', { timeout: 180_000 });
  await mp4Button.click();
  const mp4 = await mp4Download;
  expect(mp4.suggestedFilename()).toBe('gitmoire-replay.mp4');
  const mp4Path = await mp4.path();
  if (!mp4Path) throw new Error('MP4 download has no local path');
  const input = new Input({ source: new BufferSource(await readFile(mp4Path)), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  expect([track?.displayWidth, track?.displayHeight]).toEqual([1280, 720]);
  expect(await input.computeDuration()).toBeCloseTo(10, 0);
});

test('silent replay does not create an AudioContext', async ({ page }) => {
  await page.evaluate(() => {
    const state = window as Window & { __audioContextCreates?: number };
    state.__audioContextCreates = 0;
    window.AudioContext = class {
      constructor() {
        state.__audioContextCreates = (state.__audioContextCreates ?? 0) + 1;
      }
    } as unknown as typeof AudioContext;
  });
  await page.getByRole('button', { name: 'Replay', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('replay-canvas')).toBeVisible({ timeout: 15_000 });
  await dialog.getByRole('button', { name: 'Play replay' }).click();
  await expect(dialog.getByRole('button', { name: 'Pause replay' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Pause replay' }).click();
  await dialog.getByRole('slider', { name: 'Scrub replay' }).fill('30');
  expect(await page.evaluate(() => (window as Window & { __audioContextCreates?: number }).__audioContextCreates ?? 0)).toBe(0);
});
