import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { MOCK_BASE_URL, MOTION_KEY } from '../helpers';

// Untracked harness: screenshots of the video walkthrough for a blog article.
// Run: bunx playwright test -c e2e/live/playwright.article.config.ts
const OUT = process.env.SHOTS_DIR || '/Users/dhaniarfebrin/Documents/Development/personal/personal-web/public/images/bpmn-video';

async function openApp(page: Page) {
  await page.addInitScript(([baseUrl, motionKey]) => {
    localStorage.setItem(motionKey as string, 'off');
    localStorage.setItem('bpmn-ai-storage', JSON.stringify({ state: {
      provider: 'router', apiKey: 'test-key', isConfigured: true, hasAcknowledgedPrivacy: true, propertiesPanelCollapsed: true,
      availableModels: [], routerBaseUrl: baseUrl, routerModels: [{ id: 'deepseek-chat', label: 'deepseek-chat' }] }, version: 0 }));
    localStorage.removeItem('bpmn-studio.richGraph.v2');
    localStorage.removeItem('bpmn-studio.chat.v1');
  }, [MOCK_BASE_URL, MOTION_KEY] as const);
  await page.goto('/');
  await expect(page.locator('.assistant-composer textarea')).toBeVisible();
  await page.selectOption('#model-float', 'deepseek-chat');
}

async function clearNotices(page: Page) {
  const stack = page.getByTestId('notice-stack');
  for (let i = 0; i < 6 && (await stack.locator('button').count()) > 0; i += 1) {
    await stack.locator('> *').first().locator('button').last().click();
    await page.waitForTimeout(300);
  }
}

async function shot(page: Page, name: string) {
  await page.addStyleTag({ content: '.djs-context-pad { display: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
}

test('video walkthrough article shots', async ({ page }) => {
  test.setTimeout(240_000);
  fs.mkdirSync(OUT, { recursive: true });
  await openApp(page);
  await page.getByRole('button', { name: /^Leave request/ }).click();
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]').first()).toBeVisible({ timeout: 15_000 });
  // The mock model drafts forms for the user tasks, so the video shows filled-in fields.
  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('review-apply').click();
  await expect(page.getByTestId('form-workspace')).toBeVisible();
  await page.getByTitle('Back to the diagram').click();
  await expect(page.getByTestId('form-workspace')).toBeHidden();
  await clearNotices(page);
  await shot(page, 'diagram');

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Video walkthrough…' }).click();
  const dialog = page.getByTestId('video-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('video-cost')).toBeVisible();

  await dialog.getByLabel('Approved by manager? > No').check();
  await dialog.getByTestId('video-preset-sharp').click();
  await shot(page, 'dialog');
  await dialog.getByText('Advanced', { exact: true }).click(); // Sound effects sit under Advanced (v0.14.0)
  await dialog.getByLabel('Sound effects').uncheck();
  await dialog.getByTestId('video-render').click();
  await expect(page.getByTestId('video-jobs').getByRole('button', { name: /MP4|WEBM/ })).toHaveCount(2, { timeout: 180_000 });
  await page.getByTestId('video-jobs').scrollIntoViewIfNeeded();
  await shot(page, 'dialog-done');

  // Save the rendered files themselves (VIDEOS_DIR), for embedding.
  const VD = process.env.VIDEOS_DIR || OUT + '/raw';
  fs.mkdirSync(VD, { recursive: true });
  const buttons = page.getByTestId('video-jobs').getByRole('button', { name: /MP4|WEBM/ });
  for (let i = 0; i < (await buttons.count()); i += 1) {
    const dl = page.waitForEvent('download');
    await buttons.nth(i).click();
    const file = await dl;
    await file.saveAs(path.join(VD, `${i}-${file.suggestedFilename()}`));
  }

  const FR = process.env.FRAMES_DIR || OUT + '/frames';
  fs.mkdirSync(FR, { recursive: true });
  const previews = page.locator('[data-testid^="video-preview-"]');
  const n = await previews.count();
  for (let v = 0; v < n; v += 1) {
    const id = (await previews.nth(v).getAttribute('data-testid'))!.replace('video-preview-', '');
    await previews.nth(v).click();
    const video = page.getByTestId('video-preview');
    await expect(video).toBeVisible();
    const frames = await video.evaluate(async (el: HTMLVideoElement) => {
      if (!el.duration || !Number.isFinite(el.duration)) await new Promise((r) => el.addEventListener('loadedmetadata', r, { once: true }));
      el.pause();
      const out: { t: number; url: string }[] = [];
      for (let t = 1; t < el.duration; t += 1.5) {
        el.currentTime = t;
        await new Promise((r) => el.addEventListener('seeked', r, { once: true }));
        const c = document.createElement('canvas');
        c.width = el.videoWidth; c.height = el.videoHeight;
        c.getContext('2d')!.drawImage(el, 0, 0);
        out.push({ t, url: c.toDataURL('image/jpeg', 0.85) });
      }
      return out;
    });
    frames.forEach((f) => fs.writeFileSync(path.join(FR, `${id}-${String(f.t.toFixed(1)).padStart(4, '0')}s.jpg`), Buffer.from(f.url.split(',')[1], 'base64')));
    await previews.nth(v).click();
  }
});
