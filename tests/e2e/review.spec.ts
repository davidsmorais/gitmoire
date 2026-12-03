import { expect, test, type Page } from '@playwright/test';

async function openApp(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem(
      'gitmoire-updater',
      JSON.stringify({ state: { lastSeenVersion: 'dev', whatsNewDisabled: true }, version: 0 }),
    );
  });
  await page.goto('/', { timeout: 60_000 });
  await expect(page.getByPlaceholder('Search, ↑↓ to choose, ⏎ to open')).toBeVisible({
    timeout: 20_000,
  });
}

async function openDemoRepo(page: Page): Promise<void> {
  await openApp(page);
  await page.getByText('~/projects/gitmoire', { exact: true }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 10_000 });
}

test('runs a local-only agent review with editable drafts', async ({ page }) => {
  test.setTimeout(60_000);
  await openDemoRepo(page);
  await page.keyboard.press('ControlOrMeta+p');
  await page.getByPlaceholder('Type a command, branch name, or @ for files…').fill('Review working changes');
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Review your changes with an agent')).toBeVisible();
  await expect(dialog.getByText('Local-only review. Findings stay in gitmoire and cannot be posted to a provider.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Start review' }).click();

  await expect(page.getByLabel('Agent review')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('This branch assumes the response body is always present').first()).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByRole('button', { name: 'Post review' })).toBeDisabled();
  await expect(page.getByText('Nothing leaves this machine until you press Post review.')).toBeVisible();

  await page.getByRole('button', { name: 'Edit finding' }).first().click();
  const body = page.getByLabel('Finding body').first();
  await body.fill('Edited by the reviewer.');
  await page.getByRole('button', { name: 'Save' }).first().click();
  await expect(page.getByText('Edited by the reviewer.').first()).toBeVisible();

  await page.getByRole('button', { name: 'Discard all', exact: true }).click();
  await page.getByRole('button', { name: 'Discard drafts' }).click();
  await expect(page.getByText('Edited by the reviewer.')).toHaveCount(0);
  await expect(page.getByText('0 drafts')).toBeVisible();
});

test('runs a branch review from the command palette', async ({ page }) => {
  test.setTimeout(60_000);
  await openDemoRepo(page);
  await page.keyboard.press('ControlOrMeta+p');
  await page.getByPlaceholder('Type a command, branch name, or @ for files…').fill('Review branch with agent');
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Review a branch with an agent')).toBeVisible();
  await dialog.getByRole('button', { name: 'Start review' }).click();

  await expect(page.getByLabel('Agent review')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('develop...main').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Post review', exact: true })).toBeDisabled();
  await expect(page.getByText('This branch assumes the response body is always present').first()).toBeVisible({
    timeout: 15_000,
  });
});

test('reviews a pull request and posts the drafts as one review', async ({ page }) => {
  test.setTimeout(90_000);
  await openDemoRepo(page);
  await page.getByRole('button', { name: 'Pull request #12 actions' }).click();
  await page.getByRole('menuitem', { name: /View details/ }).click();
  await page.getByRole('button', { name: 'Review with agent' }).click();

  const start = page.getByRole('dialog');
  await expect(start.getByText('Review a pull request with an agent')).toBeVisible();
  await start.getByRole('button', { name: 'Start review' }).click();

  await expect(page.getByLabel('Agent review')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('This branch assumes the response body is always present').first()).toBeVisible({
    timeout: 15_000,
  });
  const post = page.getByRole('button', { name: 'Post review', exact: true });
  await expect(post).toBeEnabled();
  await post.click();

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Post review').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Post review' }).click();
  await expect(page.getByText('Review posted')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('Posted', { exact: true }).first()).toBeVisible();
});
