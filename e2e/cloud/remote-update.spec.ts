import { expect, test } from '@playwright/test';
import { FIXTURE_A, FIXTURE_B, importFile, localDiagrams, newUid, openDevice, serverDiagrams } from './cloud-helpers';

// Device B edits the diagram that device A has open. A pulls it, but a reload would lose A's unsent chat draft,
// so A shows the "Updated on another device" banner instead of reloading.
test('a remote edit with an unsent draft shows the banner; Reload applies it and clears the banner', async ({ browser, page, request }) => {
  const uid = newUid();
  await openDevice(page, uid, { signedIn: true });
  await importFile(page, FIXTURE_A);
  await page.getByTestId('cloud-status').click();
  await expect(page.getByTestId('cloud-status')).toContainText('Synced');
  await expect.poll(async () => (await serverDiagrams(request, uid)).length).toBe(1);

  const b = await (await browser.newContext()).newPage();
  await openDevice(b, uid, { signedIn: true, path: '/app' });
  await expect.poll(async () => (await localDiagrams(b)).length).toBe(2);
  const pulled = (await localDiagrams(b)).find((d) => d.id !== 'default')!;
  await b.goto(`/d/${pulled.id}`);
  await expect(b.locator('.djs-element').first()).toBeVisible();
  await importFile(b, FIXTURE_B);
  await b.getByTestId('cloud-status').click();
  await expect.poll(async () => (await serverDiagrams(request, uid))[0]?.rev).toBe(2);

  // A has typed something it has not sent, then regains focus and pulls rev 2.
  await page.locator('textarea[placeholder^="Describe"]').fill('a draft that must not be lost');
  const before = await page.locator('.djs-element').count();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));

  const banner = page.getByTestId('cloud-remote-update');
  await expect(banner).toBeVisible();
  await expect(banner).toBeInViewport({ ratio: 1 });
  expect(await page.locator('textarea[placeholder^="Describe"]').inputValue()).toBe('a draft that must not be lost');

  // Reload applies the remote diagram: the page restarts without the banner and shows device B's content.
  await page.getByTestId('cloud-reload').click();
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect(page.getByTestId('cloud-remote-update')).toHaveCount(0);
  await expect.poll(() => page.locator('.djs-element').count()).not.toBe(before);
  await b.context().close();
});
