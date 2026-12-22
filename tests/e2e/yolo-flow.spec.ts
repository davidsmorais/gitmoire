import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('gitmoire-ui') ?? '{"state":{},"version":0}');
      parsed.state = {
        ...(parsed.state ?? {}),
        commitBoxHeight: 72,
        inspectorSections: {
          ...(parsed.state?.inspectorSections ?? {}),
          files: false,
          scripts: false,
          changes: true,
        },
      };
      localStorage.setItem('gitmoire-ui', JSON.stringify(parsed));
    } catch {
      /* noop */
    }
  });
});

async function openRepo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /^gitmoire ~\// }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');
}

async function expectNoYoloToast(page: Page) {
  await page.waitForTimeout(1500);
  await expect(page.getByText(/Yolo blocked/)).toHaveCount(0);
  await expect(page.getByText(/Amended HEAD/)).toHaveCount(0);
}

test('y hits the upstream-ahead block with a warning and never opens the commit box', async ({
  page,
}) => {
  await openRepo(page);
  await page.keyboard.press('y');
  await expect(page.getByText(/Yolo blocked — main is 2 commits ahead of origin\/main/)).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByText(/Amended HEAD/)).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('Commit summary')).not.toBeFocused();
});

test('toolbar yolo button hits the same upstream-ahead block', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('button', { name: 'Yolo' }).click();
  await expect(page.getByText(/Yolo blocked — main is 2 commits ahead of origin\/main/)).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByText(/Amended HEAD/)).toHaveCount(0);
});

test('palette yolo entry shows the kbd hint and blocks after the palette closes', async ({
  page,
}) => {
  await openRepo(page);
  await page.keyboard.press('ControlOrMeta+k');
  const input = page.getByPlaceholder(/Type a command/);
  await expect(input).toBeVisible();
  await input.fill('Yolo amend');
  const option = page.getByRole('option', { name: /Yolo amend/ });
  await expect(option).toBeVisible();
  await expect(option.locator('kbd', { hasText: 'Y' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(input).toBeHidden({ timeout: 10_000 });
  await expect(page.getByText(/Yolo blocked — main is 2 commits ahead of origin\/main/)).toBeVisible({
    timeout: 10_000,
  });
});

test('blocked yolo records no undo entry so undo stays disabled', async ({ page }) => {
  await openRepo(page);
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeDisabled();
  await page.keyboard.press('y');
  await expect(page.getByText(/Yolo blocked/)).toBeVisible({ timeout: 10_000 });
  await expect(undo).toBeDisabled();
});

test('y never fires inside the commit search input', async ({ page }) => {
  await openRepo(page);
  const search = page.getByPlaceholder('Search commits…');
  await search.click();
  await page.keyboard.press('y');
  await expect(search).toHaveValue('y');
  await expectNoYoloToast(page);
});

test('y never fires inside the commit summary input', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('c');
  const summary = page.getByLabel('Commit summary');
  await expect(summary).toBeFocused({ timeout: 10_000 });
  await page.keyboard.press('y');
  await expect(summary).toHaveValue('y');
  await expectNoYoloToast(page);
});

test('y never fires with a dialog open', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('y');
  await expectNoYoloToast(page);
  await expect(dialog).toBeVisible();
});

test('y never fires with the palette open', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('ControlOrMeta+k');
  const input = page.getByPlaceholder(/Type a command/);
  await expect(input).toBeVisible();
  await page.keyboard.press('y');
  await expect(input).toHaveValue('y');
  await expect(input).toBeVisible();
  await expectNoYoloToast(page);
});

test('y never fires inside the conflict resolver', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('button', { name: /drawGraph\.ts/ }).first().click();
  await expect(page.getByText('0 of 1 resolved')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('y');
  await expectNoYoloToast(page);
  await expect(page.getByText('0 of 1 resolved')).toBeVisible();
});

test('y never fires inside an open center diff', async ({ page }) => {
  await openRepo(page);
  await page.getByText('palette-seed.sql').first().click();
  await expect(page.locator('section[aria-label^="Diff for"]')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('y');
  await expectNoYoloToast(page);
  await expect(page.locator('section[aria-label^="Diff for"]')).toBeVisible();
});

test('y never fires inside the center editor', async ({ page }) => {
  await openRepo(page);
  await page.getByText('ipc.ts', { exact: true }).first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit file' }).click();
  await expect(page.locator('section[aria-label^="Editing"]')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('y');
  await expectNoYoloToast(page);
  await expect(page.locator('section[aria-label^="Editing"]')).toBeVisible();
});

test('y never fires inside center file history', async ({ page }) => {
  await openRepo(page);
  await page.getByText('palette-seed.sql').first().click();
  await expect(page.locator('section[aria-label^="Diff for"]')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'File history' }).click();
  await expect(page.locator('section[aria-label^="History of"]')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('y');
  await expectNoYoloToast(page);
  await expect(page.locator('section[aria-label^="History of"]')).toBeVisible();
});

test('y never fires with the terminal focused', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('button', { name: 'Toggle terminal' }).click();
  await expect(page.locator('.xterm')).toBeVisible({ timeout: 10_000 });
  await page.locator('.terminal-host').click();
  const focused = await page.evaluate(
    () => !!document.activeElement?.closest?.('.terminal-host, .xterm'),
  );
  expect(focused).toBe(true);
  await page.keyboard.press('y');
  await expectNoYoloToast(page);
});

test('y never fires with a menu open', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('row').nth(0).click({ button: 'right' });
  const pushItem = page.getByRole('menuitem', { name: /^Push main/ });
  await expect(pushItem).toBeVisible();
  await page.keyboard.press('y');
  await expectNoYoloToast(page);
  await expect(pushItem).toBeVisible();
});

test.fixme(
  'Y success path amends keeping the message and undo restores pre-amend HEAD — unreachable in demo because main is statically 2-ahead with an upstream so Y always blocks, demo checkout is a no-op so no unpushed branch can be reached, and demo amend returns a fake oid without moving HEAD',
  async () => {},
);
