import { expect, test } from '@playwright/test';
import sharp from 'sharp';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  if (await dialog.waitFor({ timeout: 8_000 }).then(() => true, () => false)) await page.keyboard.press('Escape');
  await page.getByText('~/projects/gitmoire', { exact: true }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Stats', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Repo Wrapped', exact: true })).toBeEnabled();
});

test('personal Wrapped previews cards and exports private PNGs in X and square sizes', async ({ page }) => {
  await page.getByRole('button', { name: 'Repo Wrapped', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('switch', { name: 'Hide repo names and logos' })).toBeChecked();
  await expect(dialog.getByRole('switch', { name: 'Hide file names' })).toBeChecked();
  await expect(dialog.getByRole('switch', { name: 'Hide author emails' })).toBeChecked();
  await expect(dialog.getByRole('img', { name: /^Wrapped card/ })).toBeVisible();
  await page.screenshot({ path: 'test-results/wrapped-dark.png' });
  await dialog.getByRole('button', { name: 'Next →' }).click();
  await expect(dialog.getByText('Card 2 of 3')).toBeVisible();
  await dialog.getByRole('region', { name: 'Wrapped cards' }).press('ArrowRight');
  await expect(dialog.getByText('Card 3 of 3')).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save this card' }).click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe('gitmoire-wrapped.png');
  const imagePath = await download.path();
  if (!imagePath) throw new Error('PNG download has no local path');
  const image = await sharp(imagePath).metadata();
  expect([image.width, image.height]).toEqual([1200, 630]);

  await page.getByRole('button', { name: 'Repo Wrapped', exact: true }).click();
  await dialog.getByRole('button', { name: /Square/ }).click();
  await expect(dialog.getByRole('img', { name: /^Wrapped card/ })).toBeVisible();
  const squareDownload = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save this card' }).click();
  const squarePath = await (await squareDownload).path();
  if (!squarePath) throw new Error('Square PNG download has no local path');
  const square = await sharp(squarePath).metadata();
  expect([square.width, square.height]).toEqual([1080, 1080]);
});

test('repo Wrapped supports yearly and custom dates, including quiet ranges', async ({ page }) => {
  await page.getByRole('tab', { name: /^Repo ·/ }).click();
  await page.getByRole('combobox', { name: 'Stats date range' }).click();
  await page.getByRole('option', { name: '2025 Wrapped', exact: true }).click();
  await page.getByRole('button', { name: 'Repo Wrapped', exact: true }).click();
  await expect(page.getByRole('dialog').getByText(/2025-01-01 – 2025-12-31/)).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('img', { name: /^Wrapped card/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('combobox', { name: 'Stats date range' }).click();
  await page.getByRole('option', { name: 'Custom dates…', exact: true }).click();
  await page.getByLabel('Start date (UTC)').fill('2099-01-01');
  await page.getByLabel('End date (UTC)').fill('2099-01-31');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('tab', { name: 'gitmoire Close gitmoire', exact: true }).click();
  await page.getByRole('tab', { name: 'Stats', exact: true }).click();
  await expect(page.getByLabel('Start date (UTC)')).toHaveValue('2099-01-01');
  await expect(page.getByLabel('End date (UTC)')).toHaveValue('2099-01-31');
  await page.getByLabel('End date (UTC)').fill('2099-02-01');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('button', { name: 'Repo Wrapped', exact: true }).click();
  await expect(page.getByRole('dialog').getByText(/2099-01-01 – 2099-02-01/)).toBeVisible();
  await expect(page.getByRole('dialog').getByText('Card 1 of 1')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Next →' })).toBeDisabled();
  await expect(page.getByRole('dialog').getByRole('img', { name: /^Wrapped card/ })).toBeVisible();
});
