import { expect, test, type Page } from '@playwright/test';

const GITMOIRE = '/Users/demo/projects/gitmoire';
const TEMPLE = '/Users/demo/projects/temple-ui';
const GATEWAY = '/Users/demo/work/api-gateway';

async function seed(page: Page) {
  await page.addInitScript(
    ({ gitmoire, temple }) => {
      window.localStorage.setItem(
        'gitmoire-updater',
        JSON.stringify({ state: { lastSeenVersion: 'dev', whatsNewDisabled: true }, version: 0 }),
      );
      if (window.localStorage.getItem('gitmoire-settings')) return;
      window.localStorage.setItem(
        'gitmoire-settings',
        JSON.stringify({
          state: {
            repositoryGroups: [{ id: 'g-demo', name: 'Demo group', colorId: '2' }],
            repoGroupAssignments: { [gitmoire]: 'g-demo', [temple]: 'g-demo' },
            repoJumpShortcuts: { [temple]: 1 },
          },
          version: 0,
        }),
      );
    },
    { gitmoire: GITMOIRE, temple: TEMPLE },
  );
}

async function openFirstRepo(page: Page) {
  await page.goto('/');
  await page.getByText('~/projects/gitmoire', { exact: true }).click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');
}

const tab = (page: Page, path: string) => page.locator(`[role="tab"][data-tab-path="${path}"]`);

async function groupAction(page: Page, action: 'Open all in group' | 'Close all in group') {
  await page.getByRole('button', { name: 'Repository groups' }).click();
  await page.getByRole('menuitem', { name: 'Demo group' }).click();
  await page.getByRole('menuitem', { name: action }).click();
}

test('group Open all opens every member and Close all closes them again', async ({ page }) => {
  await seed(page);
  await openFirstRepo(page);
  await expect(tab(page, GITMOIRE)).toBeVisible();
  await expect(tab(page, TEMPLE)).toHaveCount(0);

  await groupAction(page, 'Open all in group');
  await expect(tab(page, TEMPLE)).toBeVisible({ timeout: 10_000 });
  await expect(tab(page, GITMOIRE)).toBeVisible();
  await expect(tab(page, GATEWAY)).toHaveCount(0);

  await groupAction(page, 'Close all in group');
  await expect(tab(page, TEMPLE)).toHaveCount(0);
  await expect(tab(page, GITMOIRE)).toHaveCount(0);
});

test('a pinned jump shortcut beats tab order', async ({ page }) => {
  await seed(page);
  await openFirstRepo(page);
  await groupAction(page, 'Open all in group');
  await expect(tab(page, TEMPLE)).toBeVisible({ timeout: 10_000 });
  await tab(page, GITMOIRE).click();
  await expect(tab(page, GITMOIRE)).toHaveAttribute('aria-selected', 'true');

  await page.keyboard.press('ControlOrMeta+1');
  await expect(tab(page, TEMPLE)).toHaveAttribute('aria-selected', 'true');
  await expect(tab(page, GITMOIRE)).toHaveAttribute('aria-selected', 'false');
});
