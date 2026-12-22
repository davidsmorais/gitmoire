import { expect, test, type Page } from '@playwright/test';
import { seedWorkingCopyUi } from './demoUiSeed';

async function openRepo(page: Page) {
  await seedWorkingCopyUi(page);
  await page.goto('/');
  await page.getByRole('button', { name: /^gitmoire ~\// }).first().click();
  await expect(page.getByPlaceholder('Search commits…')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');
}

async function seedCliProvider(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'gitmoire-settings',
      JSON.stringify({
        state: {
          ai: {
            provider: 'cli',
            apiKey: '',
            model: '',
            baseUrl: '',
            cliAgent: 'claude',
            cliPath: '',
          },
        },
        version: 0,
      }),
    );
  });
}

async function openDrawGraphConflict(page: Page) {
  await openRepo(page);
  await page.getByRole('button', { name: /drawGraph\.ts/ }).first().click();
  await expect(page.getByText('0 of 1 resolved')).toBeVisible({ timeout: 10_000 });
}

test('suggest previews a ghost resolution and accept resolves the hunk', async ({ page }) => {
  await seedCliProvider(page);
  await openDrawGraphConflict(page);
  await page.getByRole('button', { name: 'Suggest a resolution with AI' }).first().click();
  await expect(page.getByText('AI suggestion — preview only, nothing staged')).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByRole('button', { name: 'Accept', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Discard', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(page.getByText('1 of 1 resolved')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Mark resolved' })).toBeEnabled();
});

test('discard drops the ghost preview without resolving', async ({ page }) => {
  await seedCliProvider(page);
  await openDrawGraphConflict(page);
  await page.getByRole('button', { name: 'Suggest a resolution with AI' }).first().click();
  await expect(page.getByRole('button', { name: 'Discard', exact: true })).toBeVisible({
    timeout: 10_000,
  });
  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(page.getByText('0 of 1 resolved')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Mark resolved' })).toBeDisabled();
});

test('suggest without a provider asks for settings instead', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'gitmoire-settings',
      JSON.stringify({
        state: {
          ai: {
            provider: 'openai',
            apiKey: '',
            model: '',
            baseUrl: '',
          },
        },
        version: 0,
      }),
    );
  });
  await openDrawGraphConflict(page);
  await page.getByRole('button', { name: 'Suggest a resolution with AI' }).first().click();
  await expect(page.getByText('Configure an AI provider in Settings first')).toBeVisible({
    timeout: 10_000,
  });
});
