import { expect, test } from '@playwright/test';
import { newUid, openDevice } from './cloud-helpers';

test('signed in with no key: Studio AI is the default, so there is no setup screen', async ({ page }) => {
  await openDevice(page, newUid(), { fresh: true, signedIn: true });
  await expect(page.getByTestId('cloud-status')).toBeVisible();
  await expect(page.getByTestId('first-run-setup')).toHaveCount(0);
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeVisible();
});
