import { expect, test, type Page } from '@playwright/test';
import { FIXTURE } from '../helpers';

// Keyless production smoke: no LLM call, so no key is needed. Covers the DEPLOY.md items that do not
// generate a diagram: a throttled reload that still renders the canvas, no CSP violations, and one video
// render. Run: bunx playwright test -c e2e/live/playwright.keyless.config.ts

async function seed(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('bpmn-studio.debug.motion', 'off');
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({
        state: {
          provider: 'router',
          apiKey: 'smoke-key',
          isConfigured: true,
          hasAcknowledgedPrivacy: true,
          propertiesPanelCollapsed: true,
          availableModels: [],
          routerBaseUrl: 'http://127.0.0.1:9',
          routerModels: [{ id: 'mock', label: 'Mock' }],
        },
        version: 0,
      }),
    );
  });
}

function watchConsole(page: Page) {
  const bad: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || /content security policy|csp/i.test(m.text())) bad.push(m.text());
  });
  page.on('pageerror', (e) => bad.push(String(e)));
  return bad;
}

test('throttled reloads still render the canvas, with no CSP violations', async ({ page, context }) => {
  const bad = watchConsole(page);
  await seed(page);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: (400 * 1024) / 8, uploadThroughput: (400 * 1024) / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  for (let i = 0; i < 3; i++) {
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.locator('.djs-container svg').first()).toBeVisible({ timeout: 90_000 });
    await expect(page.locator('textarea[placeholder^="Describe"]')).toBeVisible({ timeout: 90_000 });
  }
  expect(bad.filter((e) => !/favicon|ERR_CONNECTION|Failed to load resource/i.test(e))).toEqual([]);
});

test('one video render completes on the live site', async ({ page }) => {
  test.setTimeout(240_000);
  const bad = watchConsole(page);
  await seed(page);
  await page.goto('/');
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeVisible();
  await page.setInputFiles('input[type=file]', FIXTURE);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Video walkthrough…' }).click();
  const dialog = page.getByTestId('video-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('video-render').click();
  const download = page.getByTestId('video-jobs').getByRole('button', { name: /MP4|WEBM/ });
  await expect(download).toBeVisible({ timeout: 200_000 });
  const dl = page.waitForEvent('download');
  await download.click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/\.(mp4|webm)$/);
  expect(bad.filter((e) => !/favicon/i.test(e))).toEqual([]);
});
