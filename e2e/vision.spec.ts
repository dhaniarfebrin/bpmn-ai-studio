import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { PARTICIPANT_SELECTOR, openApp } from './helpers';
import { storedEval } from './storage';

const SKETCH = path.resolve('e2e/fixtures/sketch.png');

test('generates a diagram from an attached image with no text', async ({ page }) => {
  await openApp(page);
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Attach image' }).click();
  await (await chooserPromise).setFiles(SKETCH);
  await expect(page.getByText('sketch.png')).toBeVisible();

  await page.getByRole('button', { name: 'Send prompt' }).click();

  await expect(page.locator('.djs-element').first()).toBeVisible({ timeout: 20_000 });
  await expect
    .poll(async () =>
      storedEval(page, (store) => {
        const chat = JSON.parse(store['bpmn-studio.chat.v1'] || '[]');
        return chat[chat.length - 1]?.display;
      }),
    )
    .toBe('Mock generated process.');
  await expect(page.getByRole('button', { name: 'Remove image' })).toHaveCount(0);
  // The mock returns a start event with a link definition for image requests; the repair pass fixes it.
  const start = await storedEval(page, (store) => {
    const graph = JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph;
    return graph.elements.find((element: { id: string }) => element.id === 'start');
  });
  expect(start).toBeDefined();
  expect(start.eventDefinition).toBeUndefined();
});

test('an image of a process next to an external party is stored with the process pool', async ({ page }) => {
  await openApp(page);
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Attach image' }).click();
  await (await chooserPromise).setFiles(SKETCH);
  await expect(page.getByText('sketch.png')).toBeVisible();
  await page.locator('textarea[placeholder^="Describe"]').fill('mock-black-box');
  await page.getByRole('button', { name: 'Send prompt' }).click();

  await expect(page.locator(PARTICIPANT_SELECTOR)).toHaveCount(2, { timeout: 20_000 });
  await expect.poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2'])).toBe(true);
  const stored = await storedEval(page, (store) => {
    const graph = JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph;
    return {
      pools: graph.pools.map((pool: { id: string; blackBox?: boolean }) => [pool.id, !!pool.blackBox]),
      lanePools: graph.lanes.map((lane: { poolId?: string }) => lane.poolId),
    };
  });
  expect(stored.pools).toEqual([['Pool_Process_mock', false], ['pool_client', true]]);
  expect(stored.lanePools).toEqual(['Pool_Process_mock']);
});

async function openOnDeepseekPresets(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({
        state: {
          provider: 'deepseek',
          apiKey: 'test-key',
          isConfigured: true,
          hasAcknowledgedPrivacy: true,
          propertiesPanelCollapsed: true,
          availableModels: [],
          routerBaseUrl: '',
          routerModels: [],
        },
        version: 0,
      }),
    );
    if (!sessionStorage.getItem('e2e-fresh')) {
      sessionStorage.setItem('e2e-fresh', '1');
      localStorage.removeItem('bpmn-studio.richGraph.v2');
      localStorage.removeItem('bpmn-studio.chat.v1');
    }
  });
  await page.goto('/');
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeVisible();
}

test('disables image attachment for a model without image support', async ({ page }) => {
  await openOnDeepseekPresets(page);
  // The default model, deepseek-flash, takes images; deepseek-v4-pro does not.
  await expect(page.getByRole('button', { name: 'Attach image' })).toBeEnabled();
  await page.selectOption('#model-float', 'deepseek-v4-pro');
  await expect(page.getByRole('button', { name: 'Attach image' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Attach image' })).toHaveAttribute(
    'title',
    'This model does not accept images. Choose another model.',
  );
});

test('blocks sending an attached image after switching to a model without image support', async ({ page }) => {
  await openOnDeepseekPresets(page);
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Attach image' }).click();
  await (await chooserPromise).setFiles(SKETCH);
  await expect(page.getByText('sketch.png')).toBeVisible();

  await page.selectOption('#model-float', 'deepseek-v4-pro');
  await page.getByRole('button', { name: 'Send prompt' }).click();

  await expect(page.getByText('The selected model (deepseek-v4-pro) does not accept images.')).toBeVisible();
  await expect(page.getByText("Can't send")).toBeVisible();
  await expect(page.getByText('Diagram Render Warning')).toHaveCount(0);
  await expect(page.getByText('sketch.png')).toBeVisible();
});

test('downscales a large photo to a JPEG before sending', async ({ page }) => {
  await openApp(page);
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/chat/completions')) sent.push(request.postData() ?? '');
  });
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 3200;
    canvas.height = 2400;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#000';
    context.fillRect(200, 200, 400, 300);
    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b!), 'image/png'),
    );
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  });
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Attach image' }).click();
  await (
    await chooserPromise
  ).setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') });
  await expect(page.getByText('photo.png')).toBeVisible();
  await page.getByRole('button', { name: 'Send prompt' }).click();
  await expect.poll(() => sent.some((body) => body.includes('data:image/'))).toBe(true);

  const url = sent.join('').match(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/)?.[0] ?? '';
  expect(url.startsWith('data:image/jpeg')).toBe(true);
  const size = await page.evaluate(
    (src) =>
      new Promise<number[]>((resolve) => {
        const img = new Image();
        img.onload = () => resolve([img.naturalWidth, img.naturalHeight]);
        img.src = src;
      }),
    url,
  );
  expect(size).toEqual([1568, 1176]);
});
