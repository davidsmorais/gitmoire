import { expect, test } from '@playwright/test';

test.setTimeout(120_000);

test('settings can review, install and remove a Herdr layout', async ({ page }) => {
  await page.goto('/');
  await page.getByText('~/projects/gitmoire', { exact: true }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'AI Assistant', exact: true }).click();
  await expect(dialog.getByText('No Herdr layouts installed via gitmoire')).toBeVisible();

  const source = dialog.getByPlaceholder('mortalius/herdr-of-the-storm');
  await source.scrollIntoViewIfNeeded();
  await source.fill('acme/storm-layout');
  await dialog.getByRole('button', { name: /Review audit/ }).click();
  await expect(dialog.getByText(/install plan:/)).toBeVisible({ timeout: 10_000 });
  await expect(dialog.getByText(/dry run: nothing was changed/)).toBeVisible();

  const install = dialog.getByRole('button', { name: /Install layout/ });
  await expect(install).toBeEnabled();
  await install.click();
  await expect(dialog.getByText('storm-layout', { exact: true })).toBeVisible({ timeout: 10_000 });

  await dialog.getByRole('button', { name: 'Remove storm-layout' }).click();
  const confirm = page.getByRole('dialog').filter({ hasText: 'Remove "storm-layout"?' });
  await expect(confirm.getByText(/Herdr app home/)).toBeVisible();
  await confirm.getByRole('button', { name: 'Remove layout' }).click();
  await expect(dialog.getByText('No Herdr layouts installed via gitmoire')).toBeVisible({
    timeout: 10_000,
  });
});
