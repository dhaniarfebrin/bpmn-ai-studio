import { expect, test } from '@playwright/test';
import { newUid, openDevice } from './cloud-helpers';

test('first run (signed in) is a guided setup: the one missing step is the AI key', async ({ page }) => {
  await openDevice(page, newUid(), { fresh: true, signedIn: true });
  const setup = page.getByTestId('first-run-setup');
  await expect(setup).toContainText('You are signed in');
  await expect(page.locator('#api-key')).toHaveCount(0); // the provider form is not on this screen

  await page.getByTestId('setup-add-key').click();
  await expect(page.locator('#api-key')).toBeVisible();
});

test('first run: "later" closes the setup and leaves the top bar usable', async ({ page }) => {
  await openDevice(page, newUid(), { fresh: true, signedIn: true });
  await page.getByTestId('setup-later').click();
  await expect(page.getByTestId('first-run-setup')).toHaveCount(0);
  await expect(page.getByTestId('cloud-status')).toBeVisible();
});
