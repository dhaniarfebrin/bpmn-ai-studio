import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { submit } from '../../e2e/helpers';
import { answerCalls, answerFormsInIndonesian, clearNotices, fit, hideContextPad, openApp, shot as takeShot, stream, TEXT, type Lang } from './shots';

// Writes the screenshots of the landing page (public/landing) as PNG into .ai/landing-shots/ (or SHOTS_DIR), one set per
// language (`<name>-en`, `<name>-id`). Run with `bun run screenshots:landing`, which then converts them to public/landing/*.webp.
// Viewport 1440x900 (the docs config), the app window only, mock LLM.

const OUT = path.resolve(process.env.SHOTS_DIR || '.ai/landing-shots');
const WORDS = {
  en: { template: /^Leave request/, forms: 'Create forms', export: 'Export', doc: 'Requirements document…', edit: 'Add a reminder after 2 days if nobody has answered' },
  id: { template: /^Pengajuan cuti Karyawan/, forms: 'Buat form', export: 'Ekspor', doc: 'Dokumen kebutuhan…', edit: 'Tambahkan pengingat setelah 2 hari bila belum ada yang menjawab' },
};
// What the model answers to the edit above: a non-interrupting 2-day timer on "Review request" that leads to a reminder task.
const REMINDER = {
  en: { timer: 'After 2 days', task: 'Send reminder', summary: 'Added a reminder: if the manager has not answered after 2 days, "Send reminder" runs.' },
  id: { timer: 'Setelah 2 hari', task: 'Kirim pengingat', summary: 'Pengingat ditambahkan: jika atasan belum menjawab setelah 2 hari, "Kirim pengingat" dijalankan.' },
};

// Only the edit-plan call is answered here; every other call falls through to the mock server.
async function answerEdit(page: Page, lang: Lang) {
  await page.route('**/v1/chat/completions', async (route) => {
    const body = route.request().postDataJSON() as { system?: string; messages?: { role: string; content: unknown }[] };
    const system = [body.system ?? '', ...(body.messages ?? []).filter((m) => m.role === 'system').map((m) => String(m.content))].join('\n');
    if (!system.includes('small JSON edit plan')) return route.fallback();
    const text = REMINDER[lang];
    const reply = JSON.stringify({
      description: text.summary,
      ops: [
        {
          kind: 'create-element',
          element: { id: 'b_remind', type: 'bpmn:BoundaryEvent', name: text.timer, attachedTo: 't_review', eventDefinition: 'timer', timer: { type: 'duration', value: 'P2D' }, cancelActivity: false, laneId: 'lane_manager' },
        },
        { kind: 'create-element', element: { id: 't_remind', type: 'bpmn:SendTask', name: text.task, laneId: 'lane_manager' } },
        { kind: 'create-flow', flow: { id: 'f_remind', from: 'b_remind', to: 't_remind', kind: 'sequence' } },
      ],
    });
    return route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*', 'cache-control': 'no-cache' },
      body: stream(reply),
    });
  });
}

async function templateLeave(page: Page, lang: Lang, { clear = true } = {}) {
  await openApp(page);
  await page.getByRole('button', { name: WORDS[lang].template }).click();
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]').first()).toBeVisible({ timeout: 15_000 });
  if (clear) {
    await clearNotices(page);
    await fit(page);
  }
}

for (const lang of ['en', 'id'] as const) {
  test.describe(lang, () => {
    test.use({ locale: lang === 'en' ? 'en-US' : 'id-ID' });
    const shot = (page: Page, name: string) => takeShot(page, `${name}-${lang}`, OUT);

    test(`chat-to-diagram-${lang}`, async ({ page }) => {
      await answerCalls(page, lang);
      await openApp(page);
      await submit(page, TEXT[lang].prompt);
      await expect(page.locator('.djs-element[data-element-id="lane_hr"]').first()).toBeVisible({ timeout: 15_000 });
      await submit(page, TEXT[lang].question);
      await expect(page.getByTestId('assistant-panel').getByText(TEXT[lang].answer, { exact: true })).toBeVisible();
      await clearNotices(page);
      await fit(page);
      await shot(page, 'chat-to-diagram');
    });

    test(`edit-by-chat-${lang}`, async ({ page }) => {
      await answerEdit(page, lang);
      await templateLeave(page, lang);
      await hideContextPad(page);
      await page.locator('.djs-element[data-element-id="t_review"] .djs-hit').first().click({ force: true });
      await page.locator('.djs-element[data-element-id="g_ok"] .djs-hit').first().click({ force: true, modifiers: ['Shift'] });
      await expect(page.getByTestId('selection-chips')).toBeVisible();
      await submit(page, WORDS[lang].edit);
      await expect(page.locator('.djs-element[data-element-id="t_remind"]').first()).toBeVisible({ timeout: 15_000 });
      await clearNotices(page);
      await fit(page);
      // Zoom in on the change (about 85 percent) so the new timer and task can be read.
      const box = await page.locator('.djs-element[data-element-id="t_remind"]').first().boundingBox();
      if (!box) throw new Error('t_remind has no box');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.keyboard.down('Control');
      for (let i = 0; i < 4; i += 1) await page.mouse.wheel(0, -120);
      await page.keyboard.up('Control');
      await page.waitForTimeout(500);
      await shot(page, 'edit-by-chat');
    });

    test(`forms-and-decisions-${lang}`, async ({ page }) => {
      if (lang === 'id') await answerFormsInIndonesian(page);
      // The offer to create forms is a notice, so it must stay.
      await templateLeave(page, lang, { clear: false });
      await page.getByRole('button', { name: WORDS[lang].forms }).click();
      await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
      await page.getByTestId('review-apply').click();
      await expect(page.getByTestId('form-workspace')).toBeVisible();
      await page.getByTestId('form-field').nth(1).click({ timeout: 5_000 });
      await clearNotices(page);
      await shot(page, 'forms-and-decisions');
    });

    test(`requirements-doc-${lang}`, async ({ page }) => {
      await templateLeave(page, lang);
      await page.getByRole('button', { name: WORDS[lang].export, exact: true }).click();
      await page.getByRole('menuitem', { name: WORDS[lang].doc }).click();
      await expect(page.getByTestId('reqdoc-workspace')).toBeVisible();
      await expect(page.getByTestId('rd-paper')).toBeVisible();
      await clearNotices(page);
      await shot(page, 'requirements-doc');
    });
  });
}
