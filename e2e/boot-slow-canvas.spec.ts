import { test, expect } from '@playwright/test';
import { importCoverage, openApp } from './helpers';

// The canvas lives in a lazy chunk. A reload with a slow chunk must still draw the persisted diagram.
test('a reload with a slow canvas chunk still draws the diagram', async ({ page, context }) => {
  await openApp(page);
  await importCoverage(page);

  const second = await context.newPage();
  await second.route(/BpmnCanvas\.tsx|BpmnCanvas-.*\.js/, async (route) => {
    await new Promise((r) => setTimeout(r, 2500));
    await route.continue();
  });
  await second.goto('/');

  await expect(second.locator('.djs-element[data-element-id="manual"]')).toBeVisible({ timeout: 15_000 });
});
