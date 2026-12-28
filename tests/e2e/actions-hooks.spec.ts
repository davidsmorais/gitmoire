import { expect, test } from '@playwright/test';

test('the hooks section lists hooks and the run-hooks toggle', async ({ page }) => {
  await page.goto('/');
  await page.getByText('~/projects/gitmoire', { exact: true }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 10_000 });

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Repository', exact: true }).click();
  await dialog.getByRole('button', { name: 'Hooks', exact: true }).click();

  await expect(dialog.getByRole('heading', { name: 'Run hooks on commit' })).toBeVisible();
  await expect(dialog.getByText('pre-commit', { exact: true })).toBeVisible();
  await expect(dialog.getByText('commit-msg', { exact: true })).toBeVisible();
  await expect(dialog.getByText('hooksPath', { exact: true }).first()).toBeVisible();
});

test('a custom action appears in the palette and runs in the background', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'gitmoire-settings',
      JSON.stringify({
        state: {
          customActions: [
            {
              id: 'demo-action',
              label: 'Say hi',
              command: 'echo',
              args: ['hi'],
              cwdMode: 'repo',
              runIn: 'background',
              confirm: false,
              icon: '',
              shortcut: '',
            },
          ],
        },
        version: 0,
      }),
    );
  });
  await page.goto('/');
  await page.getByText('~/projects/gitmoire', { exact: true }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 10_000 });

  await page.keyboard.press('ControlOrMeta+k');
  const input = page.getByPlaceholder(/Type a command/);
  await expect(input).toBeVisible();
  await input.fill('Say hi');
  await page.getByText('Say hi', { exact: true }).click();

  await expect(page.getByText(/finished/).first()).toBeVisible();
});
