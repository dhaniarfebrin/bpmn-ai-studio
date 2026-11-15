import { expect, test } from '@playwright/test';
import { newUid, openDevice } from './cloud-helpers';

test('first run is a guided setup: sign in, then the one missing step is the AI key', async ({ page }) => {
  await openDevice(page, newUid(), { fresh: true });
  const setup = page.getByTestId('first-run-setup');
  await expect(setup).toContainText('How would you like to start?');
  await expect(page.locator('#api-key')).toHaveCount(0); // the provider form is not on this screen

  await page.getByTestId('setup-sign-in').click();
  await expect(setup).toContainText('You are signed in');
  await page.getByTestId('setup-add-key').click();
  await expect(page.locator('#api-key')).toBeVisible();
});

test('first run: "look around first" closes the setup and leaves the top bar usable', async ({ page }) => {
  await openDevice(page, newUid(), { fresh: true });
  await page.getByTestId('setup-explore').click();
  await expect(page.getByTestId('first-run-setup')).toHaveCount(0);
  await expect(page.getByTestId('cloud-sign-in')).toBeVisible();
});
