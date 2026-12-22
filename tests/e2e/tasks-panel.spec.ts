import { expect, test, type Page } from '@playwright/test';

test.describe.configure({ retries: 2 });

async function openDemoRepo(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      'gitmoire-updater',
      JSON.stringify({ state: { lastSeenVersion: 'dev', whatsNewDisabled: true }, version: 0 }),
    );
  });
  await page.goto('/');
  await expect(page.getByPlaceholder('Search, ↑↓ to choose, ⏎ to open')).toBeVisible({
    timeout: 10_000,
  });
  await page.getByText('~/projects/gitmoire', { exact: true }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 15_000 });
  await page.waitForLoadState('networkidle');
}

test('tasks panel creates a branch from a task in demo mode', async ({ page }) => {
  test.setTimeout(90_000);
  await openDemoRepo(page);
  const filter = page.getByPlaceholder('Filter tasks');
  if (!(await filter.isVisible())) {
    await page.getByRole('button', { name: 'Issues', exact: true }).click();
  }
  await expect(filter).toBeVisible({ timeout: 20_000 });
  const taskRow = page.getByRole('button', { name: /Wire TASKS\.md into the unified panel/i });
  await expect(taskRow).toBeVisible({ timeout: 20_000 });
  await taskRow.click();
  const createBranch = page.locator('.border-border.bg-surface-raised').getByRole('button', { name: 'Create branch' });
  await expect(createBranch).toBeVisible();
  await createBranch.click();
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: /Created and checked out/i })).toBeVisible({
    timeout: 10_000,
  });
});