import { expect, test } from '@playwright/test';
import { GRAPH_KEY, MARKER_KEY, WORKSPACE_KEY, readStored, seedEntries, seedLocalStorageOnce, writeStored } from './idbHelpers';

test('a diagram changed on both sides after a downgrade keeps the newer one and a copy of the other', async ({ page }) => {
  const seed = seedEntries();
  await seedLocalStorageOnce(page, seed);
  await page.goto('/');
  await expect(page.locator('.djs-element[data-element-id="Start_Order"]')).toHaveCount(1);
  await expect.poll(() => readStored(page, MARKER_KEY)).not.toBeNull();
  await expect.poll(() => readStored(page, GRAPH_KEY)).toBe(seed[GRAPH_KEY]);

  // What the older build does: it edits the default diagram in localStorage and stamps it newer.
  await page.evaluate(
    ([graphKey, workspaceKey]) => {
      const record = JSON.parse(localStorage.getItem(graphKey)!);
      record.graph.description = 'Edited by the older build.';
      localStorage.setItem(graphKey, JSON.stringify(record));
      const index = JSON.parse(localStorage.getItem(workspaceKey)!);
      index.diagrams[0].updatedAt = '2099-01-01T00:00:00.000Z';
      localStorage.setItem(workspaceKey, JSON.stringify(index));
    },
    [GRAPH_KEY, WORKSPACE_KEY],
  );
  // The same diagram also changed in IndexedDB (the newer build).
  const record = JSON.parse(seed[GRAPH_KEY]);
  record.graph.description = 'Edited by the newer build.';
  await writeStored(page, GRAPH_KEY, JSON.stringify(record));

  await page.reload();
  const notice = page.getByTestId('storage-migrate-notice');
  await expect(notice).toBeInViewport({ ratio: 1 });
  await expect(notice).toContainText('(copy from older version)');

  await page.getByRole('button', { name: 'Open diagrams' }).click();
  const rows = page.getByTestId('diagram-row');
  await expect(rows.filter({ hasText: '(copy from older version)' })).toHaveCount(1);
  await expect(rows.filter({ hasText: 'Refund' })).toHaveCount(1);
});
