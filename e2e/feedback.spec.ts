import { expect, test } from '@playwright/test';
import { importCoverage, openApp } from './helpers';
import { storedEval } from './storage';

test('feedback shows diagram names only when the box is ticked, then opens the form', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page);
  await importCoverage(page);
  const names = await storedEval(page, (store) => {
    const stored = JSON.parse(store['bpmn-studio.richGraph.v2'] || '{}');
    return (stored.graph?.elements ?? []).map((e: { name: string }) => e.name).filter(Boolean);
  });
  const name = names.find((n: string) => n.length > 3)!;

  await page.getByRole('button', { name: 'Send feedback' }).click();
  await page.getByLabel('What happened?').fill('The layout looked odd');
  const preview = page.getByRole('textbox', { name: /What will be sent/ });
  await expect(preview).toHaveValue(/The layout looked odd/);
  await expect(preview).not.toHaveValue(new RegExp(name));

  await page.getByLabel('Include my diagram (its names and steps)').check();
  await expect(preview).toHaveValue(new RegExp(name));

  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Copy and open form' }).click();
  expect((await popup).url()).toContain('https://example.com/form');
  await expect(page.getByText('Copied. Paste it into the form')).toBeVisible();
});

test('a phone-sized screen gets a one-time notice', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openApp(page);
  await expect(page.getByText('Best on a laptop or desktop')).toBeVisible();
  await page.getByRole('button', { name: 'Continue anyway' }).click();
  await page.reload();
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeVisible();
  await expect(page.getByText('Best on a laptop or desktop')).toHaveCount(0);
});
