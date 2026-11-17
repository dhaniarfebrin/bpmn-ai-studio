import { expect, test } from '@playwright/test';
import { API, newUid, openDevice } from './cloud-helpers';

// Studio AI: a signed-in user with no key chats through the mock cloud's /v1/ai (api/internal/ai in the real API).
const composer = (page: import('@playwright/test').Page) => page.locator('.assistant-composer textarea');

async function sendMessage(page: import('@playwright/test').Page, text: string) {
  await composer(page).fill(text);
  await composer(page).press('Enter');
}

test('signed in with no key: chat works on Studio AI and the counter counts down', async ({ page }) => {
  await openDevice(page, newUid(), { fresh: true, signedIn: true });
  await expect(page.getByTestId('first-run-setup')).toHaveCount(0);
  await expect(page.getByTestId('studio-quota')).toHaveText('20 of 20 AI messages left today');

  await sendMessage(page, 'Create a leave request process');
  await expect(page.locator('.djs-element').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('studio-quota')).toHaveText('19 of 20 AI messages left today');
  await expect(page.getByText('API Error')).toHaveCount(0);
});

test('at the limit an alert offers the own-key wizard', async ({ page, request }) => {
  const uid = newUid();
  await request.post(`${API}/__ai-limit?uid=${uid}&limit=1`, { headers: { Authorization: `Bearer e2e:${uid}` } });
  await openDevice(page, uid, { fresh: true, signedIn: true });
  await expect(page.getByTestId('studio-quota')).toHaveText('1 of 1 AI messages left today');

  await sendMessage(page, 'Create a leave request process');
  await expect(page.getByTestId('studio-quota')).toHaveText('0 of 1 AI messages left today', { timeout: 30_000 });
  await expect(page.locator('.djs-element').first()).toBeVisible();

  await sendMessage(page, 'Add an approval step');
  const useOwnKey = page.getByRole('button', { name: 'Use my own key' });
  await expect(useOwnKey).toBeVisible({ timeout: 30_000 });
  await useOwnKey.click();
  await expect(page.locator('#api-key')).toBeVisible();
});
