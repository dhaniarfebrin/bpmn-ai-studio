import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { importCoverage, openApp, send, waitAssistant, chatLength } from './helpers';
import { STORAGE_IDB, storedEval } from './storage';

// The progressive reveal of what the assistant draws. Motion is ON here (openApp turns it off for every other spec).
const SKETCH = path.resolve('e2e/fixtures/sketch.png');
const ADD = "Add a service task named 'Notify Legal' after 'Manual check' and connect it.";
const container = '.djs-container';

type Probe = {
  playing: boolean;
  sawPlaying: boolean;
  done: boolean;
  seen: Record<string, number>;
  cursorSeen: boolean;
  statusText: string;
  replyWhilePlaying: boolean;
  markedWhilePlaying: boolean;
};

// A per-frame probe in the page: when each shape reaches opacity .5, what showed while the run played.
// `slow` stretches the animations the moment a run starts, so a test has time to interact with it.
async function probe(page: Page, ids: string[], slow = false) {
  await page.evaluate(
    ([watch, stretch, idb]) => {
      // The stored chat: IndexedDB with the flag on (read asynchronously), localStorage otherwise.
      const readChat = (): Promise<{ role?: string }[]> =>
        new Promise((resolve) => {
          if (!idb) return resolve(JSON.parse(localStorage.getItem('bpmn-studio.chat.v1') || '[]'));
          const open = indexedDB.open('bpmn-studio');
          open.onerror = () => resolve([]);
          open.onsuccess = () => {
            const db = open.result;
            if (!db.objectStoreNames.contains('kv')) {
              db.close();
              return resolve([]);
            }
            const req = db.transaction('kv', 'readonly').objectStore('kv').get('bpmn-studio.chat.v1');
            req.onsuccess = () => {
              db.close();
              resolve(JSON.parse((req.result as string | undefined) ?? '[]'));
            };
            req.onerror = () => {
              db.close();
              resolve([]);
            };
          };
        });
      // The stored chat lags the app by a flush, so a reply is a chat longer than it was when the probe started.
      let baseLength = -1;
      void readChat().then((chat) => {
        baseLength = chat.length;
      });
      const state = {
        playing: false,
        sawPlaying: false,
        done: false,
        seen: {} as Record<string, number>,
        cursorSeen: false,
        statusText: '',
        replyWhilePlaying: false,
        markedWhilePlaying: false,
      };
      (window as unknown as { __reveal: typeof state }).__reveal = state;
      const tick = () => {
        const root = document.querySelector('.djs-container');
        const playing = root?.getAttribute('data-reveal') === 'playing';
        if (playing && !state.sawPlaying && stretch) document.getAnimations().forEach((anim) => anim.updatePlaybackRate(0.08));
        state.playing = playing;
        if (playing) {
          state.sawPlaying = true;
          void readChat().then((chat) => {
            const stillPlaying = document.querySelector('.djs-container')?.getAttribute('data-reveal') === 'playing';
            if (stillPlaying && baseLength >= 0 && chat.length > baseLength && chat[chat.length - 1]?.role === 'assistant') state.replyWhilePlaying = true;
          });
          if (document.querySelector('.djs-container .ai-changed')) state.markedWhilePlaying = true;
          const text = document.querySelector('[data-testid="reveal-status"]')?.textContent;
          if (text && !state.statusText) state.statusText = text;
        }
        const cursor = document.querySelector('.ai-cursor');
        if (cursor && Number(getComputedStyle(cursor).opacity) > 0.2) state.cursorSeen = true;
        for (const id of watch) {
          const visual = document.querySelector(`.djs-element[data-element-id="${id}"] > .djs-visual`);
          if (visual && !(id in state.seen) && Number(getComputedStyle(visual).opacity) > 0.5) state.seen[id] = performance.now();
        }
        if (state.sawPlaying && !playing) state.done = true;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    [ids, slow, STORAGE_IDB] as const,
  );
}

const state = (page: Page) => page.evaluate(() => (window as unknown as { __reveal: Probe }).__reveal);
const lastRole = (page: Page) =>
  storedEval(page, (store) => {
    const chat = JSON.parse(store['bpmn-studio.chat.v1'] || '[]');
    return chat[chat.length - 1]?.role as string;
  });

test('a new diagram draws in flow order, the reply comes after, and the run ends by itself', async ({ page }) => {
  await openApp(page, { motion: true });
  await probe(page, ['start', 'task', 'end']);
  const before = await chatLength(page);
  await send(page, 'Create a simple process');

  await expect.poll(async () => (await state(page)).done, { timeout: 15_000 }).toBe(true);
  const run = await state(page);
  expect(run.seen.start).toBeLessThan(run.seen.task);
  expect(run.seen.task).toBeLessThan(run.seen.end);
  expect(run.cursorSeen).toBe(true);
  expect(run.statusText).toMatch(/Drawing/);
  // The drawing comes first: no reply while it plays.
  expect(run.replyWhilePlaying).toBe(false);
  await waitAssistant(page, before);
  await expect(page.getByTestId('reveal-status')).toHaveCount(0);
  await expect(page.locator('.ai-cursor')).toHaveCount(0);
  await expect(page.locator(container)).not.toHaveAttribute('data-reveal', 'playing');
  // Nothing is left animated or hidden on the finished diagram.
  const hidden = await page.evaluate(() =>
    [...document.querySelectorAll('.djs-container .djs-visual')].filter((visual) => Number(getComputedStyle(visual).opacity) < 1).length,
  );
  expect(hidden).toBe(0);
});

test('a click on the canvas skips to the end at once, and the reply follows', async ({ page }) => {
  await openApp(page, { motion: true });
  await probe(page, ['start'], true);
  const before = await chatLength(page);
  await send(page, 'Create a simple process');
  await expect(page.locator(container)).toHaveAttribute('data-reveal', 'playing');
  // Not the reply yet (the user's line itself may still be on its way to the store).
  expect(await lastRole(page)).not.toBe('assistant');

  await page.mouse.click(900, 700);

  await expect(page.locator(container)).not.toHaveAttribute('data-reveal', 'playing', { timeout: 1000 });
  await expect(page.locator('.ai-cursor')).toHaveCount(0);
  await expect(page.getByTestId('reveal-status')).toHaveCount(0);
  const hidden = await page.evaluate(() =>
    [...document.querySelectorAll('.djs-container .djs-visual')].filter((visual) => Number(getComputedStyle(visual).opacity) < 1).length,
  );
  expect(hidden).toBe(0);
  await waitAssistant(page, before);
});

test('the Skip button in the Assistant ends the drawing', async ({ page }) => {
  await openApp(page, { motion: true });
  await probe(page, ['start'], true);
  await send(page, 'Create a simple process');
  const skip = page.getByTestId('reveal-status').getByRole('button', { name: 'Skip' });
  await expect(skip).toBeVisible();
  await skip.click();
  await expect(page.locator(container)).not.toHaveAttribute('data-reveal', 'playing', { timeout: 1000 });
  await expect(page.getByTestId('reveal-status')).toHaveCount(0);
  await expect.poll(() => lastRole(page)).toBe('assistant');
});

test('an edit shows only what changed, and the orange marks come after the drawing', async ({ page }) => {
  await openApp(page, { motion: true });
  await importCoverage(page);
  await expect.poll(() => lastRole(page)).toBe('assistant');
  await probe(page, ['task_notify_legal']);
  const before = await chatLength(page);
  await send(page, ADD);

  await expect.poll(async () => (await state(page)).done, { timeout: 15_000 }).toBe(true);
  const run = await state(page);
  expect(run.cursorSeen).toBe(true);
  expect(run.statusText).toMatch(/Adding|Updating|Making room|Removing/);
  expect(run.markedWhilePlaying).toBe(false);
  expect(run.replyWhilePlaying).toBe(false);
  await waitAssistant(page, before);
  await expect(page.locator('.djs-element[data-element-id="task_notify_legal"]')).toHaveClass(/ai-changed/);
  await expect(page.locator('.djs-element[data-element-id="manual"]')).not.toHaveClass(/ai-changed/);
});

test('a diagram generated from an image draws itself too', async ({ page }) => {
  await openApp(page, { motion: true });
  await probe(page, ['start', 'end']);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Attach image' }).click();
  await (await chooser).setFiles(SKETCH);
  await expect(page.getByText('sketch.png')).toBeVisible();
  await page.getByRole('button', { name: 'Send prompt' }).click();

  await expect.poll(async () => (await state(page)).done, { timeout: 20_000 }).toBe(true);
  const run = await state(page);
  expect(run.sawPlaying).toBe(true);
  expect(run.seen.start).toBeLessThan(run.seen.end);
  expect(run.replyWhilePlaying).toBe(false);
  await expect.poll(() => lastRole(page)).toBe('assistant');
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('one short fade: no cursor, no status row, and the reply is not held back', async ({ page }) => {
    await openApp(page, { motion: true });
    await probe(page, ['start', 'end']);
    const before = await chatLength(page);
    await send(page, 'Create a simple process');
    await waitAssistant(page, before);
    await expect(page.locator('.djs-element[data-element-id="end"]')).toBeVisible();
    const run = await state(page);
    expect(run.cursorSeen).toBe(false);
    expect(run.statusText).toBe('');
    await expect(page.locator('.ai-cursor')).toHaveCount(0);
  });

  test('an edit marks the changes without waiting for a long drawing', async ({ page }) => {
    await openApp(page, { motion: true });
    await importCoverage(page);
    await probe(page, []);
    await send(page, ADD);
    await expect(page.locator('.djs-element[data-element-id="task_notify_legal"]')).toHaveClass(/ai-changed/, { timeout: 3000 });
    const run = await state(page);
    expect(run.cursorSeen).toBe(false);
  });
});
