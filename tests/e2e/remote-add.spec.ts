import { expect, test, type Page } from '@playwright/test';

async function openRepo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /^gitmoire ~\// }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');
}

async function openRemotes(page: Page) {
  const sidebar = page.getByRole('complementary', { name: 'Branches and refs' });
  const header = sidebar.getByRole('button', { name: /^Remotes/ });
  if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
  return sidebar;
}

test('the Remotes "+" opens the add dialog and enables submit only when both fields are filled', async ({
  page,
}) => {
  await openRepo(page);
  const sidebar = await openRemotes(page);
  await sidebar.getByRole('button', { name: 'Add remote' }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Add remote' })).toBeVisible();
  const submit = dialog.getByRole('button', { name: 'Add remote' });
  await expect(submit).toBeDisabled();

  await dialog.getByPlaceholder('origin').fill('upstream');
  await expect(submit).toBeDisabled();

  await dialog.getByPlaceholder('https://github.com/user/repo.git').fill('https://github.com/demo/upstream.git');
  await expect(submit).toBeEnabled();
});

test('adding a remote fetches it and shows its branches', async ({ page }) => {
  await openRepo(page);
  const sidebar = await openRemotes(page);
  await sidebar.getByRole('button', { name: 'Add remote' }).click();

  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('origin').fill('upstream');
  await dialog.getByPlaceholder('https://github.com/user/repo.git').fill('https://github.com/demo/upstream.git');
  await dialog.getByRole('button', { name: 'Add remote' }).click();

  await expect(page.getByText('Added remote upstream')).toBeVisible({ timeout: 10_000 });
  await expect(dialog).toBeHidden();

  const folder = sidebar.getByRole('button', { name: /^upstream/ });
  await expect(folder).toBeVisible();
  await folder.click();
  await expect(sidebar.getByTitle(/^upstream\/main — double-click to check out/)).toBeVisible();
});
