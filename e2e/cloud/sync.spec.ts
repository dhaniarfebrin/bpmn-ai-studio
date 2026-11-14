import { expect, test } from '@playwright/test';
import { FIXTURE_A, FIXTURE_B, FIXTURE_C, importFile, localDiagrams, newUid, openDevice, serverDiagrams, storedGraphs } from './cloud-helpers';

test('sign in uploads the diagram; a second device signs in as the same user and pulls it', async ({ browser, page, request }) => {
  const uid = newUid();
  await openDevice(page, uid);
  await importFile(page, FIXTURE_A);
  await expect(page.getByTestId('cloud-sign-in')).toBeVisible();
  await page.getByTestId('cloud-sign-in').click();
  await expect(page.getByTestId('cloud-status')).toContainText('Synced');
  await expect.poll(async () => (await serverDiagrams(request, uid)).length).toBe(1);

  const second = await (await browser.newContext()).newPage();
  await openDevice(second, uid);
  expect((await localDiagrams(second)).length).toBeLessThanOrEqual(1); // nothing of its own yet
  await second.getByTestId('cloud-sign-in').click();
  await expect(second.getByTestId('cloud-status')).toContainText('Synced');
  await expect.poll(async () => (await localDiagrams(second)).length).toBe(2);
  expect((await storedGraphs(second)).length).toBeGreaterThan(0);
  await second.context().close();
});

test('two devices edit the same diagram: 409 opens the dialog; "keep mine as a copy" leaves two diagrams', async ({ browser, page, request }) => {
  const { a, b } = await twoDevicesWithConflict(browser, page, request);
  await expect(a.getByTestId('cloud-conflict')).toBeVisible();
  await expect(a.getByTestId('cloud-status')).toContainText('Conflict');
  await a.getByTestId('cloud-keep-mine').click();
  await expect(a.getByTestId('cloud-conflict')).toHaveCount(0);
  await expect.poll(async () => (await serverDiagrams(request, b.uid)).length).toBe(2);
  expect(await localDiagrams(a)).toHaveLength(2);
  expect((await localDiagrams(a)).some((d) => d.name.includes('(my copy)'))).toBe(true);
  await b.page.context().close();
});

test('two devices edit the same diagram: "use server version" replaces the local one', async ({ browser, page, request }) => {
  const { a, b } = await twoDevicesWithConflict(browser, page, request);
  const serverGraph = b.graph;
  await expect(a.getByTestId('cloud-conflict')).toBeVisible();
  await a.getByTestId('cloud-use-server').click(); // the page reloads onto the replaced diagram
  await expect(a.getByTestId('cloud-status')).toContainText('Synced');
  await expect.poll(async () => (await storedGraphs(a)).join('|')).toContain(serverGraph.nodeMarker);
  expect((await serverDiagrams(request, b.uid)).length).toBe(1); // nothing was uploaded
  expect(await localDiagrams(a)).toHaveLength(1);
  await b.page.context().close();
});

import type { Browser, APIRequestContext, Page } from '@playwright/test';

/** A edits and syncs (rev 1); B pulls it, edits and pushes (rev 2); A then edits and syncs: the server answers 409. */
async function twoDevicesWithConflict(browser: Browser, a: Page, request: APIRequestContext) {
  const uid = newUid();
  await openDevice(a, uid);
  await importFile(a, FIXTURE_A);
  await a.getByTestId('cloud-sign-in').click();
  await expect(a.getByTestId('cloud-status')).toContainText('Synced');
  await expect.poll(async () => (await serverDiagrams(request, uid)).length).toBe(1);

  const b = await (await browser.newContext()).newPage();
  await openDevice(b, uid);
  await b.getByTestId('cloud-sign-in').click();
  await expect.poll(async () => (await localDiagrams(b)).length).toBe(2);
  // Open the pulled diagram (the same switch the Diagrams dialog makes) and edit it by importing another file.
  await b.evaluate(() => {
    const ws = JSON.parse(localStorage.getItem('bpmn-studio.workspace.v1')!);
    ws.activeId = ws.diagrams.find((d: { id: string }) => d.id !== ws.activeId).id;
    localStorage.setItem('bpmn-studio.workspace.v1', JSON.stringify(ws));
  });
  await b.reload();
  await expect(b.locator('.djs-element').first()).toBeVisible();
  await importFile(b, FIXTURE_B);
  await b.getByTestId('cloud-status').click();
  await expect.poll(async () => (await serverDiagrams(request, uid))[0]?.rev).toBe(2);
  const graph = { nodeMarker: 'booking' };

  await importFile(a, FIXTURE_C);
  await a.getByTestId('cloud-status').click();
  return { a, b: { page: b, uid, graph } };
}
