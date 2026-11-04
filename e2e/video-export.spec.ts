import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { importCoverage, NESTED_BOUNDARY_FIXTURE, openApp } from './helpers';

// Video walkthrough: opens from the Export menu, one scenario with AI narration off renders in the browser and downloads
// as an MP4 (an `ftyp` box right after the size) or, where the browser has no MP4 codec, a WebM (EBML header).
// Run with `E2E_PORT=5311 MOCK_LLM_PORT=4511 bunx playwright test e2e/video-export.spec.ts --output=/tmp/pw-video`.
async function renderFirstVideo(page: Page) {

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Video walkthrough…' }).click();
  const dialog = page.getByTestId('video-dialog');
  await expect(dialog).toBeVisible();

  // The main scenario is ticked; AI is off, so the cost block says no tokens are used.
  await expect(page.getByTestId('video-cost')).toContainText('0 tokens, rendering runs in your browser');
  // Sound effects sit under Advanced, which starts closed.
  await dialog.getByText('Advanced', { exact: true }).click();
  await dialog.getByLabel('Sound effects').uncheck();
  await expect(dialog.getByTestId('video-render')).toBeEnabled();
  await dialog.getByTestId('video-render').click();

  const download = page.getByTestId('video-jobs').getByRole('button', { name: /MP4|WEBM/ });
  await expect(download).toBeVisible({ timeout: 90_000 });
  const downloadPromise = page.waitForEvent('download');
  await download.click();
  const file = await downloadPromise;
  expect(file.suggestedFilename()).toMatch(/\.(mp4|webm)$/);

  const bytes = await readFile((await file.path()) as string);
  if (file.suggestedFilename().endsWith('.mp4')) {
    expect(Buffer.from(bytes.subarray(4, 8)).toString('latin1')).toBe('ftyp');
  } else {
    expect([...bytes.subarray(0, 4)]).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
  }
}

test('a picked scenario renders to a video file', async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page);
  await importCoverage(page);
  await renderFirstVideo(page);
});

// A subprocess diagram: the main scenario goes inside the subprocess (enter and leave scenes) and still downloads.
test('a diagram with a subprocess renders to a video file', async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page);
  await page.setInputFiles('input[type=file]', NESTED_BOUNDARY_FIXTURE);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await renderFirstVideo(page);
});

// The film needs a diagram and, when the diagram has User Tasks, at least one form.
test('the video item is off, with a reason, until a User Task has a form', async ({ page }) => {
  test.setTimeout(90_000);
  await openApp(page);
  await page.getByRole('button', { name: /^Leave request/ }).click();
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const video = page.getByRole('menuitem', { name: 'Video walkthrough…' });
  await expect(video).toBeDisabled();
  await expect(video).toHaveAttribute('title', /Make a form/);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('review-apply').click();
  await page.getByTestId('form-done').click();
  await expect(page.getByTestId('form-workspace')).toBeHidden();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(video).toBeEnabled();
});
