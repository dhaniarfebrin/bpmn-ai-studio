import { test, expect } from '@playwright/test';
import { step2, step3, step5 } from './graphs.mjs';
const OUT = process.env.SHOT_DIR;
for (const [name, graph] of Object.entries({ step2, step3, step5 })) {
  test(name, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.addInitScript((g) => {
      localStorage.setItem('bpmn-ai-storage', JSON.stringify({ state: { provider: 'router', apiKey: 'k', isConfigured: true, hasAcknowledgedPrivacy: true, propertiesPanelCollapsed: true, routerBaseUrl: 'http://127.0.0.1:1/v1', routerModels: [{ id: 'm', label: 'm' }] }, version: 0 }));
      localStorage.setItem('bpmn-studio.richGraph.v1', JSON.stringify({ version: 1, savedAt: new Date().toISOString(), graph: g }));
    }, graph);
    await page.goto('/');
    await expect(page.locator('.djs-element').first()).toBeVisible();
    await page.waitForTimeout(1500);
    const warn = await page.locator('[role=alert], [role=status]').allInnerTexts();
    console.log(name, 'banners:', JSON.stringify(warn).slice(0, 300));
    await page.screenshot({ path: `${OUT}/${name}.png` });
  });
}
