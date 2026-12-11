import { expect, test } from '@playwright/test';

test('scrubs a HEAD state and restores a discard only after confirmation', async ({ page }) => {
  await page.goto('/');
  await page.getByText('~/projects/gitmoire', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Open Time Machine', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Time Machine', exact: true });
  const scrubber = dialog.getByRole('slider', { name: 'Scrub timeline' });
  await expect(scrubber).toBeVisible();
  await expect(dialog.getByText(/1 gained · 0 lost/)).toBeVisible();
  const preview = dialog.getByRole('region', { name: 'Read-only preview' });
  const timeline = dialog.getByRole('region', { name: 'Timeline entries' });
  const dialogHeight = (await dialog.boundingBox())!.height;
  expect((await preview.boundingBox())!.height).toBeGreaterThan(dialogHeight / 3);
  expect((await timeline.boundingBox())!.height).toBeGreaterThan(dialogHeight / 5);
  for (const pane of [timeline, preview]) {
    expect(await pane.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  }
  await scrubber.focus();
  await page.keyboard.press('ArrowRight');
  await expect(dialog.getByRole('button', { name: /Discard snapshot/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('region', { name: 'Read-only preview' }).getByText('File changes')).toBeVisible();

  await dialog.getByRole('button', { name: 'Restore discard' }).click();
  const confirm = page.getByRole('dialog', { name: 'Apply this snapshot?' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog.getByRole('button', { name: 'Undo restore' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Restore discard' }).click();
  await confirm.getByRole('button', { name: 'Apply snapshot' }).click();
  await expect(dialog.getByRole('button', { name: 'Undo restore' })).toBeVisible();
});

test('keeps the timeline actions and preview reachable in a short zoomed window', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 450 });
  await page.goto('/');
  await page.getByText('~/projects/gitmoire', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Open Time Machine', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Time Machine', exact: true });
  const preview = dialog.getByRole('region', { name: 'Read-only preview' });
  const gained = preview.getByText(/1 gained · 0 lost/);
  await expect(gained).toBeVisible();
  await page.evaluate(() => document.documentElement.style.setProperty('zoom', '1.5'));
  const timeline = dialog.getByRole('region', { name: 'Timeline entries' });
  expect((await timeline.boundingBox())!.height).toBeGreaterThan(140);
  expect((await preview.boundingBox())!.height).toBeGreaterThan(140);
  expect(await dialog.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  const restore = timeline.getByRole('button', { name: 'Restore discard' });
  await restore.scrollIntoViewIfNeeded();
  await expect(restore).toBeInViewport({ ratio: 1 });
  await gained.scrollIntoViewIfNeeded();
  await expect(gained).toBeInViewport({ ratio: 1 });
});

test('copies a diagnostics report from Settings', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.getByText('~/projects/gitmoire', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Copy diagnostics' }).click();
  await expect(page.getByText('Diagnostics copied')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('No recent errors.');
});
