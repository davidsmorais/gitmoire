import { expect, test, type Page } from '@playwright/test';

async function openRepo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /^gitmoire ~\// }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');
}

async function openCommitMenu(page: Page, row: number) {
  await page.getByRole('row').nth(row).click({ button: 'right' });
  const edit = page.getByRole('menuitem', { name: /^Edit message/ });
  await expect(edit).toBeVisible();
  return edit;
}

test('editing an unpushed commit rewrites its message', async ({ page }) => {
  await openRepo(page);
  const edit = await openCommitMenu(page, 1);
  await expect(edit).not.toHaveAttribute('aria-disabled', 'true');
  await edit.click();

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Edit commit message' })).toBeVisible({
    timeout: 10_000,
  });
  const summary = dialog.getByLabel('Commit summary');
  await expect(summary).toHaveValue('fix(diff): handle renamed files in word diff');

  const rewritten = 'fix(diff): handle renames in the word diff';
  await summary.fill(rewritten);
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByText('Commit message updated')).toBeVisible({ timeout: 10_000 });
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row').nth(1)).toContainText(rewritten, { timeout: 10_000 });
});

test('the edit-message action is disabled for published and merge commits', async ({ page }) => {
  await openRepo(page);

  const published = await openCommitMenu(page, 2);
  await expect(published).toHaveAttribute('aria-disabled', 'true');
  await expect(published).toHaveAttribute('title', 'Published commits keep their message');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);

  const merge = await openCommitMenu(page, 4);
  await expect(merge).toHaveAttribute('aria-disabled', 'true');
});
