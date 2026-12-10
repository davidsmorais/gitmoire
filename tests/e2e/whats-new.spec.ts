import { expect, test } from '@playwright/test';

test('What\'s new shows a major/minor/patch hierarchy with rendered markdown', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await page.getByRole('tab', { name: 'Agents' }).click();
  await page.getByRole('button', { name: 'CHANGELOG' }).click();

  const dialog = page.getByRole('dialog', { name: /What's new/ });
  await expect(dialog).toBeVisible();

  await expect(dialog.getByText('MAJOR').first()).toBeVisible();
  await expect(dialog.getByText('minor').first()).toBeVisible();
  await expect(dialog.getByText('patch', { exact: true }).first()).toBeVisible();
  await expect(dialog.getByText('LATEST', { exact: true })).toBeVisible();

  // Release bodies are markdown, not raw characters.
  await expect(dialog.locator('[data-md-link], strong, ul, h3').first()).toBeVisible();
  await expect(dialog.locator('section').filter({ hasText: 'v1.0.3' }).first()).toBeVisible();
});
