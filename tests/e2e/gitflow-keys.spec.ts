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

async function expectNoToast(page: Page, pattern: RegExp) {
  await page.waitForTimeout(1500);
  await expect(page.getByText(pattern)).toHaveCount(0);
}

const DIFF_SCROLL = 'section[aria-label^="Diff for"] div.overflow-y-auto';

async function settledDiffScrollTop(page: Page): Promise<number> {
  await page.waitForSelector(DIFF_SCROLL, { timeout: 10_000 });
  const read = () => page.locator(DIFF_SCROLL).evaluate((el) => el.scrollTop);
  let last = await read();
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(150);
    const current = await read();
    if (current === last) return current;
    last = current;
  }
  return last;
}

async function openCenterDiff(page: Page) {
  await page.getByText('palette-seed.sql').first().click();
  await expect(page.locator('section[aria-label^="Diff for"]')).toBeVisible({ timeout: 10_000 });
}

test('f fetches all remotes outside inputs and layers', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('f');
  await expect(page.getByText('Fetch complete')).toBeVisible({ timeout: 10_000 });
});

test('l pulls from the default remote outside inputs and layers', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('l');
  await expect(page.getByText(/Already up to date \(demo\)/)).toBeVisible({ timeout: 10_000 });
});

test('ctrl+p pushes to the default remote outside inputs and layers', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('Control+p');
  await expect(page.getByText(/Pushed to origin \(demo\)/)).toBeVisible({ timeout: 10_000 });
});

test('plain p no longer pushes', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('p');
  await expectNoToast(page, /Pushed to origin \(demo\)/);
});

test('shift+P force pushes instead of a plain push', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.down('Shift');
  await page.keyboard.press('p');
  await page.keyboard.up('Shift');
  await page.getByRole('button', { name: 'Force push with lease' }).click();
  await expect(page.getByText(/Pushed to origin \(demo\)/)).toBeVisible({ timeout: 10_000 });
});

test('shift+T pushes with tags', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.down('Shift');
  await page.keyboard.press('t');
  await page.keyboard.up('Shift');
  await expect(page.getByText(/Pushed to origin \(demo\)/)).toBeVisible({ timeout: 10_000 });
});

test('ctrl+c cancels an armed amend but never fires while typing', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('table', { name: 'Commits' }).click({ position: { x: 8, y: 8 } });
  await page.keyboard.press('e');
  const logo = page.locator('header').first().locator('svg[aria-label="gitmoire"]');
  await expect(logo).toHaveClass(/text-warning/);
  await page.getByLabel('Commit summary').click();
  await page.keyboard.press('Control+c');
  await expect(logo).toHaveClass(/text-warning/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+c');
  await expect(logo).not.toHaveClass(/text-warning/);
});

test('ctrl+a stages all changes silently', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('Control+a');
  await page.waitForTimeout(1500);
  await expect(page.getByText(/Stage all failed/)).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('palette-seed.sql').first()).toBeVisible();
});

test('d opens the unstaged-discard confirm', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('d');
  await expect(page.getByText('Discard all 4 changes?')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Discard all 4 changes?')).toBeHidden();
});

test('c focuses the commit summary input from the graph', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('c');
  await expect(page.getByLabel('Commit summary')).toBeFocused({ timeout: 10_000 });
});

test('escape inside the commit box blurs back to the graph', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('c');
  const summary = page.getByLabel('Commit summary');
  await expect(summary).toBeFocused({ timeout: 10_000 });
  await page.keyboard.press('Escape');
  await expect(summary).not.toBeFocused({ timeout: 10_000 });
  await expect(page.getByRole('table', { name: 'Commits' })).toBeFocused();
  await expect(summary).toHaveValue('');
});

test('no key fires inside the commit search input', async ({ page }) => {
  await openRepo(page);
  const search = page.getByPlaceholder('Search commits…');
  await search.click();
  await page.keyboard.press('f');
  await expect(search).toHaveValue('f');
  await page.keyboard.press('p');
  await expect(search).toHaveValue('fp');
  await expectNoToast(page, /Fetch complete|Pushed to origin \(demo\)/);
});

test('no key fires inside the commit summary input', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('c');
  const summary = page.getByLabel('Commit summary');
  await expect(summary).toBeFocused({ timeout: 10_000 });
  await page.keyboard.press('p');
  await expect(summary).toHaveValue('p');
  await expectNoToast(page, /Pushed to origin \(demo\)/);
});

test('no key fires with a dialog open', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('f');
  await expectNoToast(page, /Fetch complete/);
  await expect(dialog).toBeVisible();
});

test('no key fires with the palette open', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('ControlOrMeta+k');
  const input = page.getByPlaceholder(/Type a command/);
  await expect(input).toBeVisible();
  await page.keyboard.press('f');
  await expect(input).toHaveValue('f');
  await expect(input).toBeVisible();
  await expectNoToast(page, /Fetch complete/);
});

test('no key fires inside the conflict resolver', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('button', { name: /drawGraph\.ts/ }).first().click();
  await expect(page.getByText('0 of 1 resolved')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('f');
  await expectNoToast(page, /Fetch complete/);
  await expect(page.getByText('0 of 1 resolved')).toBeVisible();
});

test('no key fires inside an open center diff', async ({ page }) => {
  await openRepo(page);
  await openCenterDiff(page);
  await page.keyboard.press('f');
  await expectNoToast(page, /Fetch complete/);
  await expect(page.locator('section[aria-label^="Diff for"]')).toBeVisible();
});

test('no key fires inside the center editor', async ({ page }) => {
  await openRepo(page);
  await page.getByText('ipc.ts', { exact: true }).first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit file' }).click();
  await expect(page.locator('section[aria-label^="Editing"]')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('f');
  await expectNoToast(page, /Fetch complete/);
  await expect(page.locator('section[aria-label^="Editing"]')).toBeVisible();
});

test('no key fires inside center file history', async ({ page }) => {
  await openRepo(page);
  await openCenterDiff(page);
  await page.getByRole('button', { name: 'File history' }).click();
  await expect(page.locator('section[aria-label^="History of"]')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('f');
  await expectNoToast(page, /Fetch complete/);
  await expect(page.locator('section[aria-label^="History of"]')).toBeVisible();
});

test('no key fires with the terminal focused', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('button', { name: 'Toggle terminal' }).click();
  await expect(page.locator('.xterm')).toBeVisible({ timeout: 10_000 });
  await page.locator('.terminal-host').click();
  const focused = await page.evaluate(
    () => !!(document.activeElement as HTMLElement | null)?.closest?.('.terminal-host, .xterm'),
  );
  expect(focused).toBe(true);
  await page.keyboard.press('f');
  await expectNoToast(page, /Fetch complete/);
});

test('ctrl+a and ctrl+p override the terminal', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('button', { name: 'Toggle terminal' }).click();
  await expect(page.locator('.xterm')).toBeVisible({ timeout: 10_000 });
  await page.locator('.terminal-host').click();
  const focused = await page.evaluate(
    () => !!(document.activeElement as HTMLElement | null)?.closest?.('.terminal-host, .xterm'),
  );
  expect(focused).toBe(true);
  await page.keyboard.press('Control+a');
  await page.waitForTimeout(1500);
  await expect(page.getByText(/Stage all failed/)).toHaveCount(0);
  await page.keyboard.press('Control+p');
  await expect(page.getByText(/Pushed to origin \(demo\)/)).toBeVisible({ timeout: 10_000 });
});

test('no key fires with a context menu open', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('row').nth(0).click({ button: 'right' });
  const pushItem = page.getByRole('menuitem', { name: /^Push main/ });
  await expect(pushItem).toBeVisible();
  await page.keyboard.press('f');
  await expectNoToast(page, /Fetch complete/);
  await expect(pushItem).toBeVisible();
});

test('p in an open diff navigates to the previous change without pushing', async ({ page }) => {
  await openRepo(page);
  await openCenterDiff(page);
  await expect(page.getByRole('button', { name: 'Previous change' })).toBeVisible({
    timeout: 10_000,
  });
  await settledDiffScrollTop(page);
  await page.keyboard.press('p');
  const viaKey = await settledDiffScrollTop(page);
  await expectNoToast(page, /Pushed to origin \(demo\)|Push complete/);
  await expect(page.locator('section[aria-label^="Diff for"]')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible();
  await openCenterDiff(page);
  await settledDiffScrollTop(page);
  await page.getByRole('button', { name: 'Previous change' }).click();
  const viaButton = await settledDiffScrollTop(page);
  expect(Math.abs(viaKey - viaButton)).toBeLessThanOrEqual(2);
});

test('palette stage entry runs after the palette closes', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('ControlOrMeta+k');
  const input = page.getByPlaceholder(/Type a command/);
  await expect(input).toBeVisible();
  await input.fill('Stage all changes');
  await page.keyboard.press('Enter');
  await expect(input).toBeHidden({ timeout: 10_000 });
  await page.waitForTimeout(1000);
  await expect(page.getByText(/Stage all failed/)).toHaveCount(0);
});

test('palette discard entry confirms over the closed palette', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('ControlOrMeta+k');
  const input = page.getByPlaceholder(/Type a command/);
  await expect(input).toBeVisible();
  await input.fill('Discard unstaged changes');
  await page.keyboard.press('Enter');
  await expect(input).toBeHidden({ timeout: 10_000 });
  await expect(page.getByText('Discard all 4 changes?')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Discard all 4 changes?')).toBeHidden();
});

test('palette commit entry focuses the summary after the palette closes', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('ControlOrMeta+k');
  const input = page.getByPlaceholder(/Type a command/);
  await expect(input).toBeVisible();
  await input.fill('Commit message');
  await page.keyboard.press('Enter');
  await expect(input).toBeHidden({ timeout: 10_000 });
  await expect(page.getByLabel('Commit summary')).toBeFocused({ timeout: 10_000 });
});
