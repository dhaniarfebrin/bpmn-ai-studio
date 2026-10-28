import { expect, test } from '@playwright/test';
import { importCoverage } from './helpers';

test('backup reminder shows when due, opens Diagrams, and a downloaded backup hides it', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({
        state: {
          provider: 'router',
          apiKey: 'test-key',
          isConfigured: true,
          hasAcknowledgedPrivacy: true,
          propertiesPanelCollapsed: true,
          availableModels: [],
          routerBaseUrl: '',
          routerModels: [],
        },
        version: 0,
      }),
    );
  });
  await page.goto('/');
  await importCoverage(page);
  const reminder = page.getByText('Your diagrams are saved only in this browser. Download a backup.');
  await expect(reminder).toHaveCount(0);

  // A workspace first seen 4 days ago with no backup is due.
  await page.evaluate(() =>
    localStorage.setItem('bpmn-studio.backupReminder.v1', JSON.stringify({ firstSeenAt: Date.now() - 4 * 86_400_000 })),
  );
  await page.reload();
  await expect(reminder).toBeVisible();

  await page.getByRole('button', { name: 'Back up now' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup' }).click();
  await download;
  await page.keyboard.press('Escape');
  await expect(reminder).toHaveCount(0);

  await page.reload();
  await expect(page.locator('.djs-container')).toBeVisible();
  await expect(reminder).toHaveCount(0);
});
