import { expect, test } from '@playwright/test';

test('the stats tab sits beside Home and Agents with Global and Repo views', async ({ page }) => {
  await page.goto('/');
  const whatsNew = page.getByRole('dialog');
  if (await whatsNew.waitFor({ timeout: 8_000 }).then(() => true, () => false)) {
    await page.keyboard.press('Escape');
    await expect(whatsNew).toBeHidden();
  }
  await page.getByText('~/projects/gitmoire', { exact: true }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');

  await expect(page.getByRole('tab', { name: 'Home' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Agents' })).toBeVisible();

  await page.getByRole('tab', { name: 'Stats' }).click();
  await expect(page.getByRole('tab', { name: 'Global' })).toBeVisible();
  await expect(page.getByText('Activity across all repos')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('Agent usage', { exact: true }).first()).toBeVisible();

  await page.getByRole('tab', { name: /^Repo/ }).click();
  await expect(page.getByText('Commit activity')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('Codebase makeup')).toBeVisible();
  await expect(page.getByText('Guarded by a single mage')).toBeVisible();
});
