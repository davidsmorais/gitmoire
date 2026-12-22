import { expect, test, type Page } from '@playwright/test';

async function openDemoRepo(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      'gitmoire-updater',
      JSON.stringify({ state: { lastSeenVersion: 'dev', whatsNewDisabled: true }, version: 0 }),
    );
    localStorage.setItem(
      'gitmoire-ui',
      JSON.stringify({
        state: {
          sidebarElements: {
            branches: true,
            changes: true,
            agents: true,
            worktrees: true,
            pullRequests: true,
            issues: true,
            remotes: true,
            tags: true,
            stashes: true,
            submodules: true,
            filter: true,
          },
        },
        version: 0,
      }),
    );
  });
  await page.goto('/');
  await expect(page.getByPlaceholder('Search, ↑↓ to choose, ⏎ to open')).toBeVisible({
    timeout: 10_000,
  });
  await page.getByText('~/projects/gitmoire', { exact: true }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 15_000 });
  await page.waitForLoadState('networkidle');
  const issues = page.getByRole('region', { name: 'Issues' });
  await expect(issues).toBeVisible({ timeout: 20_000 });
  const filter = issues.getByPlaceholder('Filter tasks');
  if (!(await filter.isVisible())) {
    await issues.getByRole('button', { name: /^Issues \d+$/ }).click();
  }
  await expect(filter).toBeVisible({ timeout: 20_000 });
}

test('tasks panel creates a branch from a task in demo mode', async ({ page }) => {
  test.setTimeout(90_000);
  await openDemoRepo(page);
  const issues = page.getByRole('region', { name: 'Issues' });
  const filter = issues.getByPlaceholder('Filter tasks');
  await expect(filter).toBeVisible({ timeout: 20_000 });
  const taskRow = issues.getByRole('button', { name: /Wire TASKS\.md into the unified panel/i });
  await expect(taskRow).toBeVisible({ timeout: 20_000 });
  await taskRow.click();
  const createBranch = issues.getByRole('button', { name: 'Create branch' }).last();
  await expect(createBranch).toBeVisible();
  await createBranch.click();
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: /Created and checked out/i })).toBeVisible({
    timeout: 10_000,
  });
});
