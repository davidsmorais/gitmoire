import type { Page } from '@playwright/test';

export async function seedWorkingCopyUi(page: Page) {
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
}