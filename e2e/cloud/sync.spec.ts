import { expect, test } from '@playwright/test';
import { API, FIXTURE_A, FIXTURE_B, FIXTURE_C, importFile, localDiagrams, newUid, openDevice, serverDiagrams, storedGraphs } from './cloud-helpers';

test('an edit uploads the diagram; a second device signs in as the same user and pulls it into Home', async ({ browser, page, request }) => {
  const uid = newUid();
  await openDevice(page, uid, { signedIn: true });
  await importFile(page, FIXTURE_A);
  await expect(page.getByTestId('cloud-status')).toContainText('Synced');
  await page.getByTestId('cloud-status').click();
  await expect.poll(async () => (await serverDiagrams(request, uid)).length).toBe(1);

  const second = await (await browser.newContext()).newPage();
  await openDevice(second, uid, { signedIn: true, path: '/app' });
  await expect(second.getByTestId('home')).toBeVisible();
  await expect.poll(async () => (await localDiagrams(second)).length).toBe(2);
  await expect(second.getByTestId('diagram-card')).toHaveCount(2);
  expect((await storedGraphs(second)).length).toBeGreaterThan(0);
  await second.context().close();
});

test('two devices edit the same diagram: 409 keeps both automatically, with a notice and no dialog', async ({ browser, page, request }) => {
  const { a, b } = await twoDevicesWithConflict(browser, page, request);
  await expect(a.getByTestId('cloud-copy-notice')).toBeVisible();
  // Visible is not enough: a notice placed outside the screen still counts as visible.
  await expect(a.getByTestId('cloud-copy-notice')).toBeInViewport({ ratio: 1 });
  await expect(a.getByTestId('cloud-conflict')).toHaveCount(0);
  await expect.poll(async () => (await serverDiagrams(request, b.uid)).length).toBe(2);
  await expect.poll(async () => (await localDiagrams(a)).length).toBe(2);
  expect((await localDiagrams(a)).some((d) => d.name.includes('(my copy)'))).toBe(true);
  await b.page.context().close();
});

import type { Browser, APIRequestContext, Page } from '@playwright/test';

/** A edits and syncs (rev 1); B pulls it, edits and pushes (rev 2); A then edits and syncs: the server answers 409. */
async function twoDevicesWithConflict(browser: Browser, a: Page, request: APIRequestContext) {
  const uid = newUid();
  await openDevice(a, uid, { signedIn: true });
  await importFile(a, FIXTURE_A);
  await a.getByTestId('cloud-status').click();
  await expect(a.getByTestId('cloud-status')).toContainText('Synced');
  await expect.poll(async () => (await serverDiagrams(request, uid)).length).toBe(1);

  const b = await (await browser.newContext()).newPage();
  await openDevice(b, uid, { signedIn: true, path: '/app' });
  await expect.poll(async () => (await localDiagrams(b)).length).toBe(2);
  // Open the pulled diagram from Home and edit it by importing another file.
  const pulled = (await localDiagrams(b)).find((d) => d.id !== 'default')!;
  await b.goto(`/d/${pulled.id}`);
  await expect(b.locator('.djs-element').first()).toBeVisible();
  await importFile(b, FIXTURE_B);
  await b.getByTestId('cloud-status').click();
  await expect.poll(async () => (await serverDiagrams(request, uid))[0]?.rev).toBe(2);
  const graph = { nodeMarker: 'booking' };

  await importFile(a, FIXTURE_C);
  await a.getByTestId('cloud-status').click();
  return { a, b: { page: b, uid, graph } };
}

test('a push whose reply is lost is not a conflict: the next sync adopts the server revision, with no copy', async ({ page, request }) => {
  const uid = newUid();
  await openDevice(page, uid, { signedIn: true });
  await expect(page.getByTestId('cloud-status')).toContainText('Synced');
  await request.post(`${API}/__drop-reply?uid=${uid}`);
  await importFile(page, FIXTURE_A);
  // The server stores the diagram, the client never hears about it.
  await expect.poll(async () => (await serverDiagrams(request, uid)).length, { timeout: 15_000 }).toBe(1);
  // The hook was used up: the reply of that push really was cut.
  expect(await (await request.get(`${API}/__drop-reply?uid=${uid}`)).json()).toEqual({ pending: false });
  await page.getByTestId('cloud-status').click();
  await expect(page.getByTestId('cloud-status')).toContainText('Synced');
  expect(await localDiagrams(page)).toHaveLength(1);
  expect(await serverDiagrams(request, uid)).toHaveLength(1);
  await expect(page.getByTestId('cloud-copy-notice')).toHaveCount(0);
  await expect(page.getByTestId('cloud-conflict')).toHaveCount(0);
});
