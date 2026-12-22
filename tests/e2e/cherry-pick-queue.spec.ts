import { expect, test } from '@playwright/test';
import { seedWorkingCopyUi } from './demoUiSeed';

test('three picks resume the remaining queue after resolving the second pick', async ({ page }) => {
  await seedWorkingCopyUi(page);
  await page.goto('/');
  await page.getByRole('button', { name: /^gitmoire ~\// }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('Escape');
  const outcome = await page.evaluate(async () => {
    const { ipc } = await import('/src/core/ipc.ts');
    const { useRepo } = await import('/src/features/repository/store.ts');
    const path = useRepo.getState().repo!.path;
    const commits = await ipc.history(path, { skip: 0, limit: 3 });
    const result = await ipc.cherryPickMany(path, commits.commits.map((commit) => commit.oid), true);
    await useRepo.getState().refresh();
    return result;
  });
  expect(outcome.status).toBe('conflicts');
  expect(outcome.message).toContain('1 of 3');
  await page.getByRole('button', { name: /drawGraph\.ts/ }).first().click();
  await expect(page.getByText('0 of 1 resolved')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Take all lines from side A', exact: true }).click();
  await page.getByRole('button', { name: 'Mark resolved', exact: true }).click();
  await expect(page.getByText('Cherry-pick complete: resolved pick and 1 queued commits applied (demo)')).toBeVisible();
  await expect(page.getByText('Cherry-pick in progress', { exact: true })).toHaveCount(0);
});
