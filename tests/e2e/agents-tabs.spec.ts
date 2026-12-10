import { expect, test, type Page } from '@playwright/test';

async function openApp(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem(
      'gitmoire-updater',
      JSON.stringify({ state: { lastSeenVersion: 'dev', whatsNewDisabled: true }, version: 0 }),
    );
  });
  await page.goto('/');
  await expect(page.getByPlaceholder('Search, ↑↓ to choose, ⏎ to open')).toBeVisible({
    timeout: 10_000,
  });
}

async function openDemoRepo(page: Page): Promise<void> {
  await openApp(page);
  await page.getByText('~/projects/gitmoire', { exact: true }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 10_000 });
}

async function expectAgentsView(page: Page): Promise<void> {
  await expect(page.getByText('Repositories', { exact: false }).first()).toBeVisible({
    timeout: 10_000,
  });
}

test('command palette opens the new tab page and its cards launch in place', async ({ page }) => {
  await openDemoRepo(page);
  await page.keyboard.press('ControlOrMeta+p');
  await page.getByPlaceholder('Type a command, branch name, or @ for files…').fill('New tab page');
  await page.keyboard.press('Enter');
  await expectAgentsView(page);
  await expect(page.getByRole('heading', { name: 'New tab' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Start an agent/ })).toBeEnabled();
  await expect(page.getByRole('button', { name: /Start a terminal/ })).toBeEnabled();

  await page.getByRole('button', { name: /Start a terminal/ }).click();
  await expect(page.locator('.xterm')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('tab', { name: /Terminal/ }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'New tab' })).toHaveCount(0);
});

test('alt+t opens the add agent dialog from the repo view', async ({ page }) => {
  await openDemoRepo(page);
  await page.keyboard.press('Alt+t');
  await expectAgentsView(page);
  await expect(page.getByRole('dialog').getByText('Add agent')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('alt+t opens the add agent dialog from the agents view', async ({ page }) => {
  await openDemoRepo(page);
  await page.keyboard.press('Alt+a');
  await expectAgentsView(page);
  await page.keyboard.press('Alt+t');
  await expect(page.getByRole('dialog').getByText('Add agent')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('alt+o opens the orchestrator from the repo view', async ({ page }) => {
  await openDemoRepo(page);
  await page.keyboard.press('Alt+o');
  await expectAgentsView(page);
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Orchestrator' })).toBeVisible();
  await page.keyboard.press('Escape');
});

test('graph dock terminal shows in agents and closes from there', async ({ page }) => {
  await openDemoRepo(page);
  await page.getByRole('button', { name: 'Toggle terminal' }).click();
  await expect(page.locator('.terminal-pane-host .xterm')).toBeVisible({ timeout: 10_000 });

  await page.getByRole('tab', { name: /Agents/ }).click();
  await expectAgentsView(page);
  await expect(page.getByRole('button', { name: 'Collapse repo terminals' })).toBeVisible({
    timeout: 10_000,
  });

  await page.getByRole('button', { name: 'Terminal 1', exact: true }).click();
  const dockHost = page.locator('[data-dock-terminal-host]');
  await expect(dockHost.locator('.xterm')).toBeVisible({ timeout: 10_000 });
  await dockHost.locator('.xterm-helper-textarea').focus();
  await page.keyboard.type('hello');
  await expect
    .poll(async () => (await dockHost.textContent()) ?? '')
    .toContain('hello');

  const chip = page.locator('span', { has: page.getByRole('button', { name: 'Terminal 1', exact: true }) });
  await chip.hover();
  await page.getByRole('button', { name: 'Close Terminal 1' }).click();
  await expect(page.getByRole('button', { name: 'Collapse repo terminals' })).toHaveCount(0);
  await expect(dockHost).toHaveCount(0);
});

test('right sidebar rail collapses and expands the inspector', async ({ page }) => {
  await openDemoRepo(page);
  const hide = page.getByRole('button', { name: 'Hide right sidebar' });
  await expect(hide).toBeVisible();
  await hide.click();
  await expect(page.getByRole('button', { name: 'Show right sidebar' })).toBeVisible();
  await page.getByRole('button', { name: 'Show right sidebar' }).click();
  await expect(page.getByRole('button', { name: 'Hide right sidebar' })).toBeVisible();
});
