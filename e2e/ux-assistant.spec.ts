import { expect, test } from '@playwright/test';
import { MOCK_BASE_URL, chatLength, importCoverage, openApp, send, waitAssistant } from './helpers';
import { VIEWPORTS, viewportTag, footerFits, generate, hit, measure, onTop, openProperties, overlaps, pushUnderChrome, shapesUnderChrome, shot, type Rect2 } from './ux-helpers';

// The Assistant: its card (composer docked inside), the minimized state, the drawer under 1024px, keyboard,
// motion and persistence. Owned by the Assistant (AssistantSheet, Composer, chat components).
// Related files: ux-shell (canvas, top clusters), ux-chrome, ux-notices.

for (const viewport of VIEWPORTS) {
  test.describe(`assistant at ${viewport.width}x${viewport.height}`, { tag: viewportTag(viewport) }, () => {
    test.use({ viewport });
    const belowOneSheet = viewport.width < 1280;

    for (const withProperties of [false, true]) {
      const state = withProperties ? 'with properties panel' : 'without properties panel';

      // Below 1280px opening Properties minimizes the Assistant: that combination is its own test below.
      const sheetVisible = !(belowOneSheet && withProperties);

      if (sheetVisible) {
        test(`the Assistant is a floating card with the composer inside, ${state}`, async ({ page }) => {
          await openApp(page);
          await generate(page);
          if (withProperties) await openProperties(page);
          await shot(page, `sheet-${withProperties ? 'props' : 'plain'}`);

          const rects = await measure(page);
          for (const name of ['assistant', 'promptCard', 'palette', 'header']) {
            expect(rects[name], `${name} is visible`).toBeTruthy();
          }
          // The card is inset 12px from the left and the bottom, starts under the top bar, and is a real card.
          expect(Math.abs(rects.assistant.x - 12), 'inset from the left edge').toBeLessThanOrEqual(1);
          expect(Math.abs(rects.assistant.y - (rects.header.y + rects.header.h)), 'starts under the top bar').toBeLessThanOrEqual(1);
          expect(Math.abs(viewport.height - (rects.assistant.y + rects.assistant.h) - 12), 'inset from the bottom edge').toBeLessThanOrEqual(1);
          const look = await page.getByTestId('assistant-panel').evaluate((el) => {
            const style = getComputedStyle(el);
            return { radius: parseFloat(style.borderTopLeftRadius), shadow: style.boxShadow, border: parseFloat(style.borderTopWidth) };
          });
          expect(look.radius, 'card radius').toBeGreaterThanOrEqual(16);
          expect(look.shadow, 'card shadow').not.toBe('none');
          expect(look.border, 'hairline').toBeGreaterThan(0);
          // The palette sits right of the card, in the same gutter language.
          expect(rects.palette.x, 'palette right of the card').toBeGreaterThanOrEqual(rects.assistant.x + rects.assistant.w + 8);
          // The composer lives inside the card, at its bottom, fully visible.
          expect(rects.promptCard.x).toBeGreaterThanOrEqual(rects.assistant.x - 1);
          expect(rects.promptCard.x + rects.promptCard.w).toBeLessThanOrEqual(rects.assistant.x + rects.assistant.w + 1);
          expect(rects.promptCard.y + rects.promptCard.h, 'composer at the bottom of the card').toBeLessThanOrEqual(rects.assistant.y + rects.assistant.h + 1);
          expect(rects.promptCard.y + rects.promptCard.h).toBeGreaterThanOrEqual(rects.assistant.y + rects.assistant.h - 24);

          await expect.poll(() => onTop(page.locator('textarea[placeholder^="Describe"]'))).toBe(true);
          await expect.poll(() => onTop(page.locator('.djs-palette .entry').first())).toBe(true);
          await expect.poll(() => onTop(page.locator('.djs-palette .entry').last())).toBe(true);
          await expect.poll(() => onTop(page.getByRole('button', { name: 'Collapse panel' }))).toBe(true);
        });

        test(`the composer keeps its place at the bottom of the sheet, ${state}`, async ({ page }) => {
          await openApp(page);
          if (withProperties) await openProperties(page);
          const card = page.getByTestId('prompt-card');
          const box = async () => (await card.boundingBox())!;
          const same = (a: Rect2, b: Rect2) => {
            for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(a[key] - b[key]), key).toBeLessThanOrEqual(1);
          };
          const before = await box();
          await expect(page.getByRole('button', { name: 'Collapse panel' })).toHaveCount(0); // forced open, nothing to minimize

          await generate(page);
          await shot(page, `composer-open-${withProperties ? 'props' : 'plain'}`);
          // Same box before the first message and after the conversation: it never jumps.
          same(await box(), before);

          // Minimize: the composer goes with the sheet, the rail takes over. Restore: the same box again.
          await page.getByRole('button', { name: 'Collapse panel' }).click();
          await expect(page.getByTestId('assistant-panel')).toBeHidden();
          await expect(card).toBeHidden();
          await shot(page, `composer-closed-${withProperties ? 'props' : 'plain'}`);
          await page.getByRole('button', { name: 'Expand assistant panel' }).click();
          await expect(card).toBeVisible();
          await page.waitForTimeout(300);
          same(await box(), before);
        });

        test(`composer footer holds its controls, ${state}`, async ({ page }) => {
          await openApp(page);
          await importCoverage(page);
          await send(page, "Add a service task named 'Notify Legal' after 'Manual check' and connect it.");
          await expect(page.getByTestId('prompt-card').getByRole('button', { name: /^Undo last AI change/ })).toBeVisible();
          await expect(page.getByTestId('assistant-panel')).toBeVisible();
          if (withProperties) await openProperties(page);
          const fit = await footerFits(page);
          expect(fit.overflow, 'footer overflows its box').toBeLessThanOrEqual(0);
          expect(fit.outside, 'footer controls outside its box').toBe(0);
        });
      }
    }

    test('minimizing leaves a small floating pill with Open and Ask AI, and the palette moves over', async ({ page }) => {
      await openApp(page);
      await generate(page);
      const canvas = page.locator('.canvas-area');
      const before = await measure(page);

      await page.getByRole('button', { name: 'Collapse panel' }).click();
      await expect(page.getByTestId('assistant-panel')).toBeHidden();
      await expect(page.getByTestId('prompt-card')).toBeHidden();
      await page.waitForTimeout(400);
      await shot(page, 'minimized');
      const rects = await measure(page);
      expect(rects.rail, 'pill is visible').toBeTruthy();
      expect(Math.abs(rects.rail.h - 44), 'pill height').toBeLessThanOrEqual(1);
      expect(rects.rail.w, 'pill is horizontal').toBeGreaterThan(rects.rail.h * 2);
      expect(rects.rail.w, 'pill is not a bar').toBeLessThanOrEqual(240);
      expect(Math.abs(rects.rail.x - 12)).toBeLessThanOrEqual(1);
      expect(Math.abs(rects.rail.y - (rects.header.y + rects.header.h))).toBeLessThanOrEqual(1);
      // The canvas does not change: only the palette moves over to make use of the room.
      const box = (await canvas.boundingBox())!;
      expect(Math.abs(box.width - before.canvas.w)).toBeLessThanOrEqual(1);
      expect(rects.palette.x, 'palette moved left').toBeLessThan(before.palette.x - 100);
      expect(Math.abs(rects.palette.x - 12), 'palette at the edge, under the pill').toBeLessThanOrEqual(2);
      expect(rects.palette.y, 'palette starts below the pill').toBeGreaterThanOrEqual(rects.rail.y + rects.rail.h + 4);
      expect(overlaps(rects, ['rail', 'palette', 'zoomToolbar', 'watermark', 'header'])).toEqual([]);
      await expect(page.getByRole('button', { name: 'Expand assistant panel' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Ask AI' })).toBeVisible();
      await expect.poll(() => onTop(page.getByRole('button', { name: 'Ask AI' }))).toBe(true);

      // Ask AI opens the card and puts the cursor in the composer; the palette goes back.
      await page.getByRole('button', { name: 'Ask AI' }).click();
      await expect(page.getByTestId('assistant-panel')).toBeVisible();
      await expect(page.locator('textarea[placeholder^="Describe"]')).toBeFocused();
      await page.waitForTimeout(400);
      const after = await measure(page);
      expect(Math.abs(after.palette.x - before.palette.x)).toBeLessThanOrEqual(2);
    });

    test('Ctrl+K opens a minimized sheet and focuses the composer, Escape minimizes it again', async ({ page }) => {
      await openApp(page);
      await generate(page);
      await page.getByRole('button', { name: 'Collapse panel' }).click();
      await expect(page.getByTestId('assistant-panel')).toBeHidden();
      await page.getByTestId('zoom-toolbar').getByTitle('Fit to Screen').focus();
      await page.keyboard.press('Control+k');
      await expect(page.getByTestId('assistant-panel')).toBeVisible();
      await expect(page.locator('textarea[placeholder^="Describe"]')).toBeFocused();
      // Escape works from the composer too, and the focus moves to the rail's Open button.
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('assistant-panel')).toBeHidden();
      await expect(page.getByRole('button', { name: 'Expand assistant panel' })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('assistant-panel')).toBeVisible();
    });

    test('a reply that arrives while minimized shows a dot on the rail and a toast that opens the sheet', async ({ page }) => {
      await openApp(page);
      await importCoverage(page);
      await send(page, "mock-slow Add a service task named 'Notify Legal' after 'Manual check' and connect it.");
      await page.getByRole('button', { name: 'Collapse panel' }).click();
      await expect(page.getByTestId('assistant-panel')).toBeHidden();
      const toast = page.getByTestId('completion-toast');
      // mock-slow waits 10 s in each of the three calls: the intent check, the edit and its follow-up.
      await expect(toast).toBeVisible({ timeout: 45_000 });
      await expect(page.getByTestId('assistant-unread')).toBeVisible();
      await shot(page, 'minimized-reply');
      await toast.getByRole('button', { name: 'View in Assistant' }).click();
      await expect(page.getByTestId('assistant-panel')).toBeVisible();
      await expect(page.getByTestId('assistant-unread')).toHaveCount(0);
      await expect(toast).toHaveCount(0);
    });

    test('minimizing fits the diagram to the freed canvas, reopening keeps it clear of the card', async ({ page }) => {
      await openApp(page);
      await generate(page);
      // The middle of the diagram's shapes on screen.
      const centre = () =>
        page.evaluate(() => {
          const boxes = [...document.querySelectorAll('g.djs-shape .djs-visual')]
            .map((el) => el.getBoundingClientRect())
            .filter((box) => box.width > 0);
          const left = Math.min(...boxes.map((box) => box.left));
          const right = Math.max(...boxes.map((box) => box.right));
          return (left + right) / 2;
        });
      const open = await centre();
      await page.getByRole('button', { name: 'Collapse panel' }).click();
      await page.waitForTimeout(700);
      const minimized = await centre();
      expect(minimized, 'the diagram moves left into the freed canvas').toBeLessThan(open - 40);
      expect(await shapesUnderChrome(page)).toEqual([]);
      await page.getByRole('button', { name: 'Expand assistant panel' }).click();
      await page.waitForTimeout(700);
      expect(await shapesUnderChrome(page), 'nothing under the reopened card').toEqual([]);
      expect(await centre(), 'the diagram is back to the right of the card').toBeGreaterThan(minimized + 40);
    });

    test('minimizing the sheet re-fits a diagram that would sit under the chrome', async ({ page }) => {
      await openApp(page);
      await generate(page);
      await pushUnderChrome(page);
      expect(await shapesUnderChrome(page), 'the panned diagram is under the chrome before the sheet changes').not.toEqual([]);
      await page.getByRole('button', { name: 'Collapse panel' }).click();
      await page.waitForTimeout(700);
      expect(await shapesUnderChrome(page)).toEqual([]);
    });
  });
}

test('first run at 1024px: the sheet holds the examples and the composer, and gives way to Properties', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openApp(page);
  const rects = await measure(page);
  expect(rects.assistant, 'sheet is open on first run').toBeTruthy();
  const heading = page.getByRole('heading', { name: 'What process do you want to map?' });
  await expect(heading).toBeVisible();
  // Examples and the composer are inside the sheet, clear of the palette and each other.
  const example = page.getByRole('button', { name: /^Customer orders online/ });
  await expect(example).toBeVisible();
  const box = (await example.boundingBox())!;
  const exampleRect = { x: box.x, y: box.y, w: box.width, h: box.height };
  expect(exampleRect.x).toBeGreaterThanOrEqual(rects.assistant.x);
  expect(exampleRect.x + exampleRect.w).toBeLessThanOrEqual(rects.assistant.x + rects.assistant.w);
  expect(hit(exampleRect, rects.promptCard)).toBe(false);
  expect(hit(exampleRect, rects.palette)).toBe(false);
  expect(overlaps(rects, ['assistant', 'palette', 'zoomToolbar', 'watermark', 'header'])).toEqual([]);
  await expect(page.getByRole('button', { name: 'Collapse panel' }), 'nothing to minimize on an empty start').toHaveCount(0);
  await shot(page, 'first-run');

  // Properties below 1280px: the sheet gives way to the rail; Ask AI brings the sheet back and closes Properties.
  await openProperties(page);
  await expect(page.getByTestId('assistant-panel')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Ask AI' })).toBeVisible();
  await page.getByRole('button', { name: 'Ask AI' }).click();
  await expect(page.getByTestId('assistant-panel')).toBeVisible();
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Show Properties Panel' })).toBeVisible();
});

test('while it works the composer says so and Send becomes a round Cancel button', async ({ page }) => {
  await openApp(page);
  await send(page, 'mock-slow Create a simple approval process.');
  const working = page.locator('textarea[placeholder="Working on it…"]');
  await expect(working).toBeDisabled();
  const cancel = page.getByTestId('prompt-card').getByRole('button', { name: 'Cancel' });
  await expect(cancel).toBeVisible();
  await expect(page.getByTestId('prompt-card').getByRole('button', { name: 'Send prompt' })).toHaveCount(0);
  await expect(page.getByTestId('assistant-panel').getByRole('status')).toBeVisible();
  await cancel.click();
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeEnabled({ timeout: 2_000 });
  await expect(page.getByRole('button', { name: 'Send prompt' })).toBeVisible();
});

test('the card fades and slides in about 180ms, and not at all with reduced motion', async ({ page }) => {
  await openApp(page);
  const duration = () =>
    page.getByTestId('assistant-panel').evaluate((el) => getComputedStyle(el).transitionDuration.split(',')[0].trim());
  expect(await duration()).toBe('0.18s');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await duration()).toBe('0s');
});

test('the minimized state is kept for the next visit', async ({ page, context }) => {
  await openApp(page);
  await generate(page);
  await page.getByRole('button', { name: 'Collapse panel' }).click();
  await expect(page.getByTestId('assistant-panel')).toBeHidden();
  // A new page has no init script, so it boots from storage like a reload.
  const reloaded = await context.newPage();
  await reloaded.goto('/');
  await expect(reloaded.getByRole('button', { name: 'Expand assistant panel' })).toBeVisible();
  await expect(reloaded.getByTestId('assistant-panel')).toBeHidden();
});

test.describe('narrow screens: the Assistant is a drawer over the canvas', () => {
  test.use({ viewport: { width: 900, height: 800 } });

  test('first run opens it; Escape, the scrim and the button close it', async ({ page }) => {
    await openApp(page);
    const canvas = page.locator('.canvas-area');
    await expect(page.getByTestId('assistant-panel')).toBeVisible();
    await expect(page.getByTestId('assistant-scrim')).toBeVisible();
    await expect(page.locator('textarea[placeholder^="Describe"]')).toBeVisible();
    await shot(page, 'drawer-first-run');
    const sheet = (await page.getByTestId('assistant-panel').boundingBox())!;
    const header = (await page.locator('[data-testid="app-header"]').boundingBox())!;
    expect(Math.abs(sheet.y - (header.y + header.height)), 'drawer starts under the top bar').toBeLessThanOrEqual(1);
    expect(sheet.width).toBeLessThanOrEqual(352);
    // A floating card inset 12px from the edge, over the full-bleed canvas.
    const canvasBox = (await canvas.boundingBox())!;
    expect(Math.abs(canvasBox.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(canvasBox.width - 900)).toBeLessThanOrEqual(1);
    expect(Math.abs(sheet.x - 12)).toBeLessThanOrEqual(1);
    expect(sheet.x + sheet.width, 'card floats over the canvas').toBeGreaterThan(canvasBox.x);

    await page.locator('textarea[placeholder^="Describe"]').focus();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('assistant-panel')).toBeHidden();
    await expect(page.getByTestId('assistant-scrim')).toHaveCount(0);
    await page.getByRole('button', { name: 'Expand assistant panel' }).click();
    await expect(page.getByTestId('assistant-panel')).toBeVisible();
    await page.mouse.click(850, 400);
    await expect(page.getByTestId('assistant-panel')).toBeHidden();
    await page.getByRole('button', { name: 'Ask AI' }).click();
    await expect(page.locator('textarea[placeholder^="Describe"]')).toBeFocused();
  });

  test('with a diagram it starts closed; Ask AI opens it, and Properties closes it', async ({ page }) => {
    await openApp(page);
    await importCoverage(page);
    // The empty start opened the drawer; a click on the scrim closes it.
    await page.mouse.click(850, 400);
    await expect(page.getByTestId('assistant-panel')).toBeHidden();
    const canvasBefore = (await page.locator('.canvas-area').boundingBox())!;
    await page.getByRole('button', { name: 'Ask AI' }).click();
    await expect(page.getByTestId('assistant-panel')).toBeVisible();
    await expect(page.locator('textarea[placeholder^="Describe"]')).toBeFocused();
    const canvasOpen = (await page.locator('.canvas-area').boundingBox())!;
    expect(canvasOpen.width, 'the drawer does not push the canvas').toBe(canvasBefore.width);
    expect(await onTop(page.locator('textarea[placeholder^="Describe"]'))).toBe(true);
    await page.getByRole('button', { name: 'Show Properties Panel' }).click();
    await expect(page.getByTestId('assistant-panel')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Hide Properties Panel' })).toBeVisible();
  });
});

test.describe('composer footer in Indonesian', () => {
  test.use({ viewport: { width: 1024, height: 768 }, locale: 'id-ID' });

  test('holds its controls in the narrowest docked sheet', async ({ page }) => {
    await page.addInitScript((baseUrl) => {
      localStorage.setItem(
        'bpmn-ai-storage',
        JSON.stringify({
          state: {
            provider: 'router',
            apiKey: 'test-key',
            isConfigured: true,
            hasAcknowledgedPrivacy: true,
            propertiesPanelCollapsed: true,
            availableModels: [],
            routerBaseUrl: baseUrl,
            routerModels: [{ id: 'mock', label: 'Mock' }],
          },
          version: 0,
        }),
      );
      if (!sessionStorage.getItem('e2e-fresh')) {
        sessionStorage.setItem('e2e-fresh', '1');
        localStorage.removeItem('bpmn-studio.richGraph.v2');
        localStorage.removeItem('bpmn-studio.chat.v1');
      }
    }, MOCK_BASE_URL);
    await page.goto('/');
    const prompt = page.locator('textarea[placeholder^="Jelaskan"]');
    await expect(prompt).toBeVisible();
    await page.selectOption('#model-float', 'mock');
    await importCoverage(page);
    const before = await chatLength(page);
    await prompt.fill("Add a service task named 'Notify Legal' after 'Manual check' and connect it.");
    await prompt.press('Enter');
    await waitAssistant(page, before);
    await expect(page.getByTestId('prompt-card').getByRole('button', { name: /^Batalkan perubahan AI/ })).toBeVisible();
    const fit = await footerFits(page);
    expect(fit.overflow, 'footer overflows its box').toBeLessThanOrEqual(0);
    expect(fit.outside, 'footer controls outside its box').toBe(0);
    // Properties takes the screen below 1280px: the sheet becomes the rail, in Indonesian too.
    await page.getByRole('button', { name: 'Tampilkan Panel Properti' }).click();
    await expect(page.getByRole('button', { name: 'Buka panel asisten' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tanya AI' })).toBeVisible();
  });
});
