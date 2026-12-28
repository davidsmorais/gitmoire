import { expect, test } from '@playwright/test';
import { seedWorkingCopyUi } from './demoUiSeed';

test('folder stage checkbox receives clicks after the hover reveal settles', async ({ page }) => {
  await seedWorkingCopyUi(page);
  await page.goto('/');
  const whatsNew = page.getByRole('dialog', { name: /What's new/ });
  await whatsNew.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
  if (await whatsNew.isVisible()) {
    await whatsNew.getByRole('button', { name: 'Close' }).first().click();
    await expect(whatsNew).toBeHidden();
  }
  await page.getByText('~/projects/gitmoire', { exact: true }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 10_000 });

  await page.getByRole('button', { name: 'Folder tree' }).click();
  const folderRow = page.getByRole('button', { name: 'Collapse folder src/core' });
  await folderRow.hover();
  const checkbox = page.getByRole('checkbox', { name: 'Stage all in src/core' });
  await expect.poll(() => checkbox.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');

  const box = await checkbox.boundingBox();
  if (!box) throw new Error('no folder checkbox');
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const hitCheckbox = await page.evaluate(
    ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('[role="checkbox"]')),
    point,
  );
  expect(hitCheckbox).toBe(true);

  await page.mouse.click(point.x, point.y);
  await expect(checkbox).toBeFocused();
  await expect(page.getByText('ipc.ts', { exact: true })).toBeVisible();
});
