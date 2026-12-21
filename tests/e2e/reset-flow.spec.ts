import { expect, test, type Page } from '@playwright/test';

async function openRepo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /^gitmoire ~\// }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');
}

function armedBanner(page: Page, mode: string) {
  return page.getByText(new RegExp(`Reset ${mode} armed — click a commit to reset to it`));
}

async function expectNoResetToast(page: Page) {
  await page.waitForTimeout(1500);
  await expect(page.getByText(/Soft reset to [0-9a-f]+ done/)).toHaveCount(0);
  await expect(page.getByText(/Mixed reset to [0-9a-f]+ done/)).toHaveCount(0);
  await expect(page.getByText(/Hard reset to [0-9a-f]+ done/)).toHaveCount(0);
}

async function armViaDialog(page: Page, mode: 'Soft' | 'Mixed' | 'Hard') {
  await openRepo(page);
  await page.keyboard.press('r');
  const dialog = page.getByRole('dialog', { name: 'Reset branch' });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  if (mode !== 'Mixed') await dialog.getByRole('radio', { name: new RegExp(mode) }).click();
  await dialog.getByRole('button', { name: 'Pick target commit' }).click();
  await expect(dialog).toBeHidden();
  await expect(armedBanner(page, mode.toLowerCase())).toBeVisible({ timeout: 10_000 });
}

test('r opens the reset dialog with mixed preselected', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('r');
  const dialog = page.getByRole('dialog', { name: 'Reset branch' });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(dialog.getByRole('radio', { name: /Mixed/ })).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.getByRole('radio', { name: /Soft/ })).toHaveAttribute('aria-checked', 'false');
  await expect(dialog.getByRole('radio', { name: /Hard/ })).toHaveAttribute('aria-checked', 'false');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/Reset \w+ armed — click a commit to reset to it/)).toHaveCount(0);
});

test('mixed reset completes on graph click with a done toast', async ({ page }) => {
  await armViaDialog(page, 'Mixed');
  await page.getByRole('row').nth(3).click();
  await expect(page.getByText(/Mixed reset to [0-9a-f]+ done/)).toBeVisible({ timeout: 10_000 });
  await expect(armedBanner(page, 'mixed')).toBeHidden();
});

test('soft reset arms via the palette and records an undo entry', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('ControlOrMeta+k');
  const input = page.getByPlaceholder(/Type a command/);
  await expect(input).toBeVisible();
  await input.fill('Reset branch');
  await page.keyboard.press('Enter');
  await expect(input).toBeHidden({ timeout: 10_000 });
  const dialog = page.getByRole('dialog', { name: 'Reset branch' });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await dialog.getByRole('radio', { name: /Soft/ }).click();
  await dialog.getByRole('button', { name: 'Pick target commit' }).click();
  await expect(armedBanner(page, 'soft')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('row').nth(2).click();
  await expect(page.getByText(/Soft reset to [0-9a-f]+ done/)).toBeVisible({ timeout: 10_000 });
  await expect(armedBanner(page, 'soft')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
});

test('hard reset confirms first and cancel keeps the arm', async ({ page }) => {
  await armViaDialog(page, 'Hard');
  await page.getByRole('row').nth(3).click();
  const confirm = page.getByRole('dialog', { name: /Hard reset to [0-9a-f]+\?/ });
  await expect(confirm).toBeVisible({ timeout: 10_000 });
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toBeHidden();
  await expect(armedBanner(page, 'hard')).toBeVisible();
  await expectNoResetToast(page);
  await page.getByRole('row').nth(3).click();
  await expect(page.getByRole('dialog', { name: /Hard reset to [0-9a-f]+\?/ })).toBeVisible({
    timeout: 10_000,
  });
  await page.getByRole('button', { name: 'Hard reset', exact: true }).click();
  await expect(page.getByText(/Hard reset to [0-9a-f]+ done/)).toBeVisible({ timeout: 10_000 });
  await expect(armedBanner(page, 'hard')).toBeHidden();
});

test('escape mid-arm disarms silently and the graph selects again', async ({ page }) => {
  await armViaDialog(page, 'Mixed');
  await page.keyboard.press('Escape');
  await expect(armedBanner(page, 'mixed')).toBeHidden();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectNoResetToast(page);
  await page.getByRole('row').nth(1).click();
  await expectNoResetToast(page);
  await expect(armedBanner(page, 'mixed')).toHaveCount(0);
});

test('r then s in the commit context menu soft resets to that commit', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('row').nth(2).click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: /Reset here \(soft\)/ })).toBeVisible({
    timeout: 10_000,
  });
  await page.keyboard.press('r');
  await page.keyboard.press('s');
  await expect(page.getByText(/Soft reset to [0-9a-f]+ done/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('menu')).toHaveCount(0);
});

test('r then m in the commit context menu mixed resets to that commit', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('row').nth(2).click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: /Reset here \(mixed\)/ })).toBeVisible({
    timeout: 10_000,
  });
  await page.keyboard.press('r');
  await page.keyboard.press('m');
  await expect(page.getByText(/Mixed reset to [0-9a-f]+ done/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('menu')).toHaveCount(0);
});

test('r then h in the commit context menu hard resets after confirming', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('row').nth(2).click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: /Reset here \(hard\)/ })).toBeVisible({
    timeout: 10_000,
  });
  await page.keyboard.press('r');
  await page.keyboard.press('h');
  const confirm = page.getByRole('dialog', { name: /Hard reset to [0-9a-f]+\?/ });
  await expect(confirm).toBeVisible({ timeout: 10_000 });
  await confirm.getByRole('button', { name: 'Hard reset', exact: true }).click();
  await expect(page.getByText(/Hard reset to [0-9a-f]+ done/)).toBeVisible({ timeout: 10_000 });
});

test.fixme(
  'R while dirty shows the redirect toast and never opens the dialog',
  async ({ page }) => {
    await openRepo(page);
    await page.keyboard.press('r');
    await expect(page.getByText(/Reset is blocked while .* is in progress/)).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByRole('dialog', { name: 'Reset branch' })).toHaveCount(0);
  },
);
