import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { submit } from '../../e2e/helpers';
import { answerCalls, answerFormsInIndonesian, clearNotices, fit, hideContextPad, openApp, shot as takeShot, TEXT, type Lang } from './shots';

// Writes the screenshots of the landing page (public/landing) as PNG into .ai/landing-shots/ (or SHOTS_DIR), one set per
// language (`<name>-en`, `<name>-id`). Run with `bun run screenshots:landing`, which then converts them to public/landing/*.webp.
// Viewport 1440x900 (the docs config), the app window only, mock LLM.

const OUT = path.resolve(process.env.SHOTS_DIR || '.ai/landing-shots');
const WORDS = {
  en: { template: /^Leave request/, forms: 'Create forms', export: 'Export', doc: 'Requirements document…', edit: 'Add a reminder after 2 days if nobody has answered' },
  id: { template: /^Pengajuan cuti Karyawan/, forms: 'Buat form', export: 'Ekspor', doc: 'Dokumen kebutuhan…', edit: 'Tambahkan pengingat setelah 2 hari bila belum ada yang menjawab' },
};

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
      await templateLeave(page, lang);
      await hideContextPad(page);
      await page.locator('.djs-element[data-element-id="t_review"] .djs-hit').first().click({ force: true });
      await page.locator('.djs-element[data-element-id="g_ok"] .djs-hit').first().click({ force: true, modifiers: ['Shift'] });
      await expect(page.getByTestId('selection-chips')).toBeVisible();
      await page.locator('.assistant-composer textarea').fill(WORDS[lang].edit);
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
