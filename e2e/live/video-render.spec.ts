import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { FIXTURE, openApp } from '../helpers';

const OUT = '/private/tmp/claude-505/-Users-dhaniarfebrin-Documents-Development-personal-bpmn-ai-studio/cb3d2763-91b6-4bda-9948-bb89899a56da/scratchpad/video-out';
const cases = [
  { name: 'small-default', file: FIXTURE, height: 0, fps: 0 },
  { name: 'compensation', file: '/private/tmp/claude-505/-Users-dhaniarfebrin-Documents-Development-personal-bpmn-ai-studio/cb3d2763-91b6-4bda-9948-bb89899a56da/scratchpad/compensation.bpmn', height: 0, fps: 0, pick: 'exc' },
  { name: 'big-1080p60', file: path.resolve('src/lib/fixtures/contract-laid-out.bpmn'), height: 1080, fps: 60 },
];
const only = process.env.CASE;

for (const c of cases.filter((x) => !only || x.name === only)) {
  test(`${c.name}`, async ({ page }, info) => {
    mkdirSync(OUT, { recursive: true });
    await openApp(page);
    await page.setInputFiles('input[type=file]', c.file);
    await expect(page.locator('.djs-element').first()).toBeVisible();
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Video walkthrough…' }).click();
    const dialog = page.getByTestId('video-dialog');
    await expect(dialog).toBeVisible();
    if ((c as { pick?: string }).pick) {
      for (const box of await dialog.locator('label[data-testid^="video-scenario-"] input[type=checkbox]').all()) await box.uncheck();
      for (const row of await dialog.locator('label[data-testid^="video-scenario-exc"] input[type=checkbox]').all()) await row.check();
    }
    if (c.height) await dialog.locator('select:has(option[value="1080"])').selectOption(String(c.height));
    if (c.fps) await dialog.locator('select:has(option[value="60"])').selectOption(String(c.fps));
    await page.evaluate(() => {
      (window as unknown as { __peak: number }).__peak = 0;
      setInterval(() => {
        const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
        if (m) (window as unknown as { __peak: number }).__peak = Math.max((window as unknown as { __peak: number }).__peak, m.usedJSHeapSize);
      }, 500);
    });
    const t0 = Date.now();
    await dialog.getByTestId('video-render').click();
    const download = page.getByTestId('video-jobs').getByRole('button', { name: /MP4|WEBM/ });
    await expect(download).toBeVisible({ timeout: 280_000 });
    const secs = (Date.now() - t0) / 1000;
    const peak = await page.evaluate(() => (window as unknown as { __peak: number }).__peak);
    const dl = page.waitForEvent('download');
    await download.click();
    const file = await dl;
    const dest = path.join(OUT, `${info.project.name}-${c.name}-${file.suggestedFilename()}`);
    copyFileSync((await file.path()) as string, dest);
    console.log(`RESULT ${info.project.name} ${c.name}: render ${secs.toFixed(1)}s, peak JS heap ${(peak / 1048576).toFixed(0)} MB, file ${dest}`);
  });
}
