import { test, expect, type Page } from '@playwright/test';
import { FIXTURE, openApp, submit } from './helpers';
import { storedEval } from './storage';

const NO_CHANGE =
  'I could not find anything to change for that request. Try naming the step, lane or pool you mean.';

const undoButton = (page: Page) => page.getByRole('button', { name: /^Undo last AI change/ });

const storedUpdatedAt = (page: Page) =>
  storedEval(page, 
    (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null')?.graph?.meta?.updatedAt ?? null,
  );

test('an edit that changes nothing says so and writes nothing', async ({ page }) => {
  await openApp(page);
  await submit(page, 'Create an order process');
  await expect(page.locator('.djs-element').first()).toBeVisible();
  // The first diagram leaves the empty canvas as a restore point; importing over it adds one more.
  await page.setInputFiles('input[type=file]', FIXTURE);
  await expect(undoButton(page)).toHaveAttribute('aria-label', /2 saved/);
  // The store is written with a short delay (FLUSH_MAX_WAIT_MS in src/lib/storage/cachedPort.ts): let the import land.
  await page.waitForTimeout(1_500);
  const updatedAt = await storedUpdatedAt(page);
  expect(updatedAt).not.toBeNull();

  // No mock branch matches this request: the plan answers needsFullGraph and
  // editGraph's catch-all returns the state unchanged (only `description`
  // differs). A new generic default branch in the mock would change what this proves.
  await submit(page, 'change nothing please');

  const last = await storedEval(page, (store) => {
    const chat = JSON.parse(store['bpmn-studio.chat.v1'] || '[]');
    return chat[chat.length - 1];
  });
  expect(last).toMatchObject({ role: 'assistant', display: NO_CHANGE });
  await expect(page.getByText(NO_CHANGE).first()).toBeVisible();
  await expect(page.getByText('BPMN diagram updated')).toHaveCount(0);
  // The toast must not look like a success.
  await expect(page.locator('[role=status] [data-icon="info"]')).toBeVisible();
  await expect(page.locator('[role=status] [data-icon="success"]')).toHaveCount(0);
  // Guard only, not red evidence: base never snapshotted a no-op either.
  await expect(undoButton(page)).toHaveAttribute('aria-label', /2 saved/);
  await page.waitForTimeout(1_500);
  expect(await storedUpdatedAt(page)).toBe(updatedAt);
});
