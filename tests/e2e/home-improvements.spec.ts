import { expect, test, type Page } from '@playwright/test';

test.setTimeout(120_000);

const GITMOIRE = '/Users/demo/projects/gitmoire';

async function openApp(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'gitmoire-updater',
      JSON.stringify({ state: { lastSeenVersion: 'dev', whatsNewDisabled: true }, version: 0 }),
    );
  });
  await page.goto('/');
  await expect(page.getByText('Recent repositories')).toBeVisible({ timeout: 10_000 });
}

test('home shows the stats strip and links to the stats view', async ({ page }) => {
  await openApp(page);
  await expect(page.getByText('At a glance')).toBeVisible();
  for (const label of ['Most opened', 'Most terminal sessions', 'Most commits', 'Most recent']) {
    await expect(page.getByText(label, { exact: true })).toBeVisible();
  }
  await page.getByRole('button', { name: /View stats/ }).click();
  await expect(page.getByRole('tab', { name: /^Stats/ })).toHaveAttribute('aria-selected', 'true');
});

test('the agents rail toggles the sidebar from any state', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('Alt+A');
  const repositories = page.getByRole('region', { name: 'Repositories' });
  await expect(repositories).toBeVisible();
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(repositories).toBeHidden();
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(repositories).toBeVisible();
});

test('a repository tab can set and remove its logo from the context menu', async ({ page }) => {
  await openApp(page);
  await page.getByText('~/projects/gitmoire', { exact: true }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');

  const tab = page.locator(`[role="tab"][data-tab-path="${GITMOIRE}"]`);
  await tab.click({ button: 'right' });
  await page.getByRole('menuitem', { name: /Set logo/ }).click();
  await expect(page.getByRole('dialog').getByText('Project logo')).toBeVisible();
  await page.getByRole('button', { name: 'Save logo' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  await tab.click({ button: 'right' });
  await page.getByRole('menuitem', { name: /Remove logo/ }).click();
  await expect(page.getByText('Logo removed')).toBeVisible();
});
