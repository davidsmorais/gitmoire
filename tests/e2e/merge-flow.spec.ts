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

async function expectNoMergeToast(page: Page) {
  await page.waitForTimeout(1500);
  await expect(page.getByText(/Merged .* \(demo\)/)).toHaveCount(0);
}

const LOCAL_BRANCHES = [
  'develop',
  'hotfix/lane-colors',
  'feature/diff-viewer',
  'release/0.4',
  'fix/stash-race',
];

function intoCurrentDialog(page: Page) {
  return page.getByRole('dialog', { name: 'Merge branch' });
}

function intoTargetDialog(page: Page) {
  return page.getByRole('dialog', { name: 'Merge into branch' });
}

test('m opens the merge-into-current picker with merge-commit default', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('m');
  const dialog = intoCurrentDialog(page);
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(dialog.getByText(/The current branch stays checked out/)).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: 'Always create a merge commit' })).toBeChecked();
  await expect(dialog.getByRole('button', { name: 'Merge', exact: true })).toBeDisabled();
});

test('picker lists local demo branches only, never remotes tags or head', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('m');
  const dialog = intoCurrentDialog(page);
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(dialog.getByRole('radio')).toHaveCount(LOCAL_BRANCHES.length);
  for (const name of LOCAL_BRANCHES) {
    await expect(dialog.getByRole('radio', { name })).toBeVisible();
  }
  await expect(dialog.getByRole('radio', { name: 'main', exact: true })).toHaveCount(0);
  await expect(dialog.getByText('origin/main', { exact: true })).toHaveCount(0);
  await expect(dialog.getByText('v0.4.0', { exact: true })).toHaveCount(0);
  await expect(dialog.getByText('v0.3.0', { exact: true })).toHaveCount(0);
});

test('dirty i aborts with the stash-or-commit error and performs zero checkout or merge', async ({
  page,
}) => {
  await openRepo(page);
  await page.keyboard.press('i');
  const dialog = intoTargetDialog(page);
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(dialog.getByText(/then merge main into it/)).toBeVisible();
  await dialog.getByRole('radio', { name: 'develop' }).click();
  await dialog.getByRole('button', { name: 'Checkout and merge' }).click();
  await expect(page.getByText(/stash or commit before merging into another branch/)).toBeVisible({
    timeout: 10_000,
  });
  await expect(dialog).toBeVisible();
  await expectNoMergeToast(page);
  await expect(dialog).toBeVisible();
});

test('M proceeds on a dirty tree and toasts the demo merge ok', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('m');
  const dialog = intoCurrentDialog(page);
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await dialog.getByRole('radio', { name: 'develop' }).click();
  await dialog.getByRole('button', { name: 'Merge', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });
  await expect(page.getByText('Merged develop (demo)')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
});

test('demo M never surfaces the conflict flow', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('m');
  const dialog = intoCurrentDialog(page);
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await dialog.getByRole('radio', { name: 'feature/diff-viewer' }).click();
  await dialog.getByRole('button', { name: 'Merge', exact: true }).click();
  await expect(page.getByText('Merged feature/diff-viewer (demo)')).toBeVisible({
    timeout: 10_000,
  });
  await expectNoMergeConflictUi(page);
});

async function expectNoMergeConflictUi(page: Page) {
  await page.waitForTimeout(1500);
  await expect(page.getByText('0 of 1 resolved')).toHaveCount(0);
  await expect(page.getByText(/has conflicts/)).toHaveCount(0);
}

test('palette M and I entries show Kbd hints and arm the picker', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('ControlOrMeta+k');
  const input = page.getByPlaceholder(/Type a command/);
  await expect(input).toBeVisible();
  await input.fill('Merge branch into current');
  const mergeOption = page.getByRole('option', { name: /Merge branch into current/ });
  await expect(mergeOption).toBeVisible();
  await expect(mergeOption.locator('kbd', { hasText: 'M' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(input).toBeHidden({ timeout: 10_000 });
  await expect(intoCurrentDialog(page)).toBeVisible({ timeout: 10_000 });
  await intoCurrentDialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(intoCurrentDialog(page)).toBeHidden({ timeout: 10_000 });

  await page.keyboard.press('ControlOrMeta+k');
  await expect(input).toBeVisible();
  await input.fill('Merge current into branch');
  const intoOption = page.getByRole('option', { name: /Merge current into branch/ });
  await expect(intoOption).toBeVisible();
  await expect(intoOption.locator('kbd', { hasText: 'I' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(input).toBeHidden({ timeout: 10_000 });
  await expect(intoTargetDialog(page)).toBeVisible({ timeout: 10_000 });
});

test('m and i never fire inside the commit search input', async ({ page }) => {
  await openRepo(page);
  const search = page.getByPlaceholder('Search commits…');
  await search.click();
  await page.keyboard.press('m');
  await page.keyboard.press('i');
  await expect(search).toHaveValue('mi');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectNoMergeToast(page);
});

test('m and i never fire inside the commit summary input', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('c');
  const summary = page.getByLabel('Commit summary');
  await expect(summary).toBeFocused({ timeout: 10_000 });
  await page.keyboard.press('m');
  await page.keyboard.press('i');
  await expect(summary).toHaveValue('mi');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectNoMergeToast(page);
});

test('m and i never fire with a dialog or the palette open', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog');
  await expect(settings).toBeVisible();
  await page.keyboard.press('m');
  await page.keyboard.press('i');
  await expectNoMergeToast(page);
  await expect(intoCurrentDialog(page)).toHaveCount(0);
  await expect(intoTargetDialog(page)).toHaveCount(0);
  await expect(settings).toBeVisible();
  await page.keyboard.press('Escape');

  await page.keyboard.press('ControlOrMeta+k');
  const input = page.getByPlaceholder(/Type a command/);
  await expect(input).toBeVisible();
  await page.keyboard.press('m');
  await page.keyboard.press('i');
  await expect(input).toHaveValue('mi');
  await expect(input).toBeVisible();
  await expectNoMergeToast(page);
  await page.keyboard.press('Escape');
});

test('m and i type into the picker filter instead of re-arming', async ({ page }) => {
  await openRepo(page);
  await page.keyboard.press('m');
  const dialog = intoCurrentDialog(page);
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  const filter = dialog.getByPlaceholder('Filter branches…');
  await expect(filter).toBeFocused();
  await page.keyboard.press('i');
  await expect(filter).toHaveValue('i');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expectNoMergeToast(page);
});

test('m and i never fire inside the conflict resolver', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('button', { name: /drawGraph\.ts/ }).first().click();
  await expect(page.getByText('0 of 1 resolved')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('m');
  await page.keyboard.press('i');
  await expectNoMergeToast(page);
  await expect(intoCurrentDialog(page)).toHaveCount(0);
  await expect(intoTargetDialog(page)).toHaveCount(0);
  await expect(page.getByText('0 of 1 resolved')).toBeVisible();
});

test('m and i never fire inside an open center diff', async ({ page }) => {
  await openRepo(page);
  await page.getByText('palette-seed.sql').first().click();
  await expect(page.locator('section[aria-label^="Diff for"]')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('m');
  await page.keyboard.press('i');
  await expectNoMergeToast(page);
  await expect(page.locator('section[aria-label^="Diff for"]')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('m and i never fire inside the center editor', async ({ page }) => {
  await openRepo(page);
  await page.getByText('ipc.ts', { exact: true }).first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit file' }).click();
  await expect(page.locator('section[aria-label^="Editing"]')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('m');
  await page.keyboard.press('i');
  await expectNoMergeToast(page);
  await expect(page.locator('section[aria-label^="Editing"]')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('m and i never fire inside center file history', async ({ page }) => {
  await openRepo(page);
  await page.getByText('palette-seed.sql').first().click();
  await expect(page.locator('section[aria-label^="Diff for"]')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'File history' }).click();
  await expect(page.locator('section[aria-label^="History of"]')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('m');
  await page.keyboard.press('i');
  await expectNoMergeToast(page);
  await expect(page.locator('section[aria-label^="History of"]')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('m and i never fire with the terminal focused or a menu open', async ({ page }) => {
  await openRepo(page);
  await page.getByRole('button', { name: 'Toggle terminal' }).click();
  await expect(page.locator('.xterm')).toBeVisible({ timeout: 10_000 });
  await page.locator('.terminal-host').click();
  const focused = await page.evaluate(
    () => !!document.activeElement?.closest?.('.terminal-host, .xterm'),
  );
  expect(focused).toBe(true);
  await page.keyboard.press('m');
  await page.keyboard.press('i');
  await expectNoMergeToast(page);

  await page.keyboard.press('Escape');
  await page.getByRole('row').nth(0).click({ button: 'right' });
  const pushItem = page.getByRole('menuitem', { name: /^Push main/ });
  await expect(pushItem).toBeVisible();
  await page.keyboard.press('m');
  await page.keyboard.press('i');
  await expectNoMergeToast(page);
  await expect(pushItem).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('dragging a local branch onto another in the graph opens bidirectional merge choices and guards worktree checkout', async ({
  page,
}) => {
  await openRepo(page);
  const featureChip = page.locator('[data-branch-chip="feature/diff-viewer"]').first();
  const mainChip = page.locator('[data-branch-chip="main"]').first();
  await expect(featureChip).toBeVisible({ timeout: 10_000 });
  await expect(mainChip).toBeVisible({ timeout: 10_000 });

  await featureChip.dragTo(featureChip);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await featureChip.dragTo(mainChip);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(
    dialog.getByRole('button', { name: /Merge feature\/diff-viewer into main/ }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: /Merge main into feature\/diff-viewer/ }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: /Rebase feature\/diff-viewer onto main/ }),
  ).toBeVisible();

  await dialog.getByRole('button', { name: /Merge main into feature\/diff-viewer/ }).click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });
  await expect(
    page.getByText(/feature\/diff-viewer is checked out in worktree gitmoire-feature-diff-viewer/),
  ).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Switch worktree' })).toBeVisible();

  await featureChip.dragTo(mainChip);
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await dialog.getByRole('button', { name: /Merge feature\/diff-viewer into main/ }).click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });
  await expect(page.getByText('Merged feature/diff-viewer (demo)')).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();

  const sidebarMain = page.locator('aside [draggable="true"]').filter({ hasText: 'main' }).first();
  await expect(sidebarMain).toBeVisible({ timeout: 10_000 });
  await featureChip.dragTo(sidebarMain);
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(
    dialog.getByRole('button', { name: /Merge feature\/diff-viewer into main/ }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });

  await sidebarMain.dragTo(featureChip);
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(
    dialog.getByRole('button', { name: /Merge main into feature\/diff-viewer/ }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });
});
