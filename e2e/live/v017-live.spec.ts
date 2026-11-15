import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';

// v0.17.0 on the deployed site, in the Indonesian UI, typed the way a layperson would: casual, informal,
// a bit sloppy. The key comes only from env LIVE_E2E_KEY and is never written to a file.
//   LIVE_E2E_KEY=<DeepSeek key> bunx playwright test -c e2e/live/playwright.v017.config.ts
const KEY = process.env.LIVE_E2E_KEY || '';
const OUT = process.env.LIVE_E2E_OUT || path.join(os.tmpdir(), 'bpmn-v017');
const GEN_TIMEOUT = 120_000;
const promptBox = 'textarea[placeholder^="Jelaskan"], textarea[placeholder^="Tanyakan"]';

let ctx: BrowserContext;
let page: Page;
const consoleErrors: string[] = [];

const shot = (p: Page, name: string) => p.screenshot({ path: path.join(OUT, `${name}.png`) });
const assistant = (p: Page) => p.getByRole('region', { name: 'Asisten' });
const aiLabels = (p: Page) => assistant(p).getByText('AI', { exact: true });
const lastReply = async (p: Page) =>
  (await aiLabels(p).last().locator('xpath=..').innerText()).replace(/^AI\s*/, '');
const shapes = (p: Page) => p.locator('.djs-element.djs-shape');
// A blank diagram still holds the one default start event.
const expectBlank = (p: Page) => expect.poll(() => shapes(p).count()).toBeLessThanOrEqual(1);

async function prompt(p: Page, text: string) {
  const before = await aiLabels(p).count();
  const box = p.locator(promptBox);
  await box.fill(text);
  await box.press('Enter');
  await expect.poll(() => aiLabels(p).count(), { timeout: GEN_TIMEOUT }).toBeGreaterThan(before);
  await waitDone(p);
  await p.waitForTimeout(2500);
}

// A reply is done when no status shows and the composer is usable again. A structure-change confirmation
// ("Terapkan perubahan struktur?") can appear first and hides the composer: a person would accept it.
async function waitDone(p: Page) {
  const deadline = Date.now() + GEN_TIMEOUT;
  for (;;) {
    const apply = p.getByRole('button', { name: 'Terapkan perubahan', exact: true });
    if (await apply.count()) {
      console.log('NOTE confirmation dialog shown, accepted');
      await apply.click();
    }
    const area = assistant(p).locator('textarea');
    if ((await assistant(p).getByRole('status').count()) === 0 && (await area.count()) && (await area.isEnabled())) return;
    if (Date.now() > deadline) throw new Error('timeout waiting for the reply to finish');
    await p.waitForTimeout(500);
  }
}

async function exportXml(p: Page) {
  await p.getByRole('button', { name: 'Ekspor', exact: true }).click();
  const [dl] = await Promise.all([
    p.waitForEvent('download'),
    p.getByRole('menuitem', { name: 'Ekspor BPMN' }).click(),
  ]);
  return fs.readFileSync((await dl.path())!, 'utf8');
}
const names = (xml: string) => Array.from(xml.matchAll(/ name="([^"]*)"/g)).map((m) => m[1]);

async function newDiagram(p: Page, name: string) {
  await p.getByRole('button', { name: 'Buka daftar diagram' }).click();
  const dlg = p.getByRole('dialog');
  await dlg.getByPlaceholder('Nama diagram baru').fill(name);
  await dlg.getByRole('button', { name: 'Diagram baru' }).click();
  await p.keyboard.press('Escape');
  await expect(p.getByRole('dialog')).toHaveCount(0);
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  expect(KEY, 'set LIVE_E2E_KEY').not.toBe('');
  fs.mkdirSync(OUT, { recursive: true });
  ctx = await browser.newContext({ acceptDownloads: true, locale: 'id-ID', viewport: { width: 1440, height: 900 } });
  page = await ctx.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300));
  });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message.slice(0, 300)}`));
});

test.afterAll(async () => {
  console.log('CONSOLE_ERRORS', JSON.stringify(consoleErrors.map((e) => e.replaceAll(KEY || '\u0000', '***'))));
  await ctx?.close();
});

test('V0 buka situs, pakai key DeepSeek', async () => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Saya mengerti' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: /^(Change|Ubah)$/ }).click();
  await dlg.locator('#provider').selectOption('deepseek');
  await dlg.locator('#api-key').fill(KEY);
  await dlg.getByRole('button', { name: 'Hubungkan' }).click();
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator(promptBox)).toBeVisible();
});

test('V1 prompt tanpa subjek: ditanya dulu, kanvas tidak digambar asal', async () => {
  await prompt(page, 'buat diagram');
  const reply = await lastReply(page);
  await shot(page, 'v1-bare');
  expect(reply).toContain('Diagram tentang apa');
  await expect(assistant(page).getByRole('button', { name: 'Persetujuan pengajuan cuti' })).toBeVisible();
  await expectBlank(page);
  // v0.18.0: a question about the app on an empty canvas is answered, not held with "what diagram?".
  await prompt(page, 'apakah app ini support DMN?');
  const dmnReply = await lastReply(page);
  console.log('V1 question ->', dmnReply.slice(0, 160));
  expect(dmnReply).not.toContain('Diagram tentang apa');
  await expectBlank(page);
  // Casual spellings are recorded, not asserted: they show which wordings a layperson types that are not recognised.
  for (const casual of ['buatin diagram dong', 'bikin diagram aja', 'gambarin proses ya', 'tolong bikinin alur']) {
    try {
      await prompt(page, casual);
      const r = await lastReply(page);
      console.log(`V1 "${casual}" -> ${r.includes('Diagram tentang apa') ? 'ASKS (four picks)' : 'no picks: ' + r.slice(0, 110)}`);
    } catch (e) {
      await shot(page, `v1-stuck-${casual.split(' ')[0]}`);
      console.log(`V1 "${casual}" -> STUCK: ${String(e).split('\n')[0].slice(0, 160)}`);
      await page.reload();
    }
  }
});

test('V2 bahasa awam: bikin proses cuti, lalu Undo kembali ke kanvas kosong dan Redo', async () => {
  // A fresh diagram: the casual prompts in V1 may already have drawn something, which would add undo steps.
  await newDiagram(page, 'Cuti awam');
  await prompt(
    page,
    'bikinin proses orang minta cuti ke atasannya, kalo atasan setuju lanjut ke HR, kalo nggak ya ditolak aja',
  );
  const xml = await exportXml(page);
  fs.writeFileSync(path.join(OUT, 'v2.bpmn'), xml);
  console.log('V2 names:', JSON.stringify(names(xml)));
  expect(names(xml).length).toBeGreaterThanOrEqual(4);
  expect(xml).toMatch(/exclusiveGateway/);
  await shot(page, 'v2-generated');
  const chatBefore = await aiLabels(page).count();

  await assistant(page).getByRole('button', { name: /Batalkan perubahan AI/ }).click();
  await page.getByRole('button', { name: 'Pulihkan diagram', exact: true }).click(); // confirm "Pulihkan diagram sebelumnya?"
  await page.waitForTimeout(1500);
  await shot(page, 'v2-undo');
  await expectBlank(page);
  expect(await aiLabels(page).count()).toBeGreaterThanOrEqual(chatBefore); // the chat survives the undo

  await assistant(page).getByRole('button', { name: 'Ulangi perubahan AI' }).click();
  await page.waitForTimeout(1500);
  expect(await shapes(page).count()).toBeGreaterThan(3);
});

test('V3 minta ubah pakai kata sehari-hari, dan tanya tanpa mengubah diagram', async () => {
  await prompt(page, 'eh tambahin langkah cek dokumen sama HR dulu sebelum disetujui ya');
  const edited = await exportXml(page);
  fs.writeFileSync(path.join(OUT, 'v3-edit.bpmn'), edited);
  console.log('V3 names:', JSON.stringify(names(edited)));
  expect(names(edited).some((n) => /dokumen/i.test(n))).toBe(true);
  await shot(page, 'v3-edited');

  await prompt(page, 'sebenernya siapa sih yang nentuin cutinya disetujui?');
  const reply = await lastReply(page);
  console.log('V3 answer:', reply.slice(0, 240));
  expect(reply.length).toBeGreaterThan(10);
  expect(names(await exportXml(page))).toEqual(names(edited));
});

test('V3b v0.18.0: permintaan samar di diagram berisi ditanya balik, diagram tidak berubah', async () => {
  const before = names(await exportXml(page));
  for (const vague of ['bagusin dong', 'ubah dikit aja']) {
    await prompt(page, vague);
    const reply = await lastReply(page);
    console.log(`V3b "${vague}" -> ${reply.includes('Apa yang perlu diubah') ? 'ASKS (four picks)' : 'no picks: ' + reply.slice(0, 120)}`);
    await shot(page, `v3b-${vague.split(' ')[0]}`);
    expect(reply).toContain('Apa yang perlu diubah');
    expect(names(await exportXml(page))).toEqual(before);
  }
  await assistant(page).getByRole('button', { name: 'Jelaskan apa yang dilakukan diagram ini' }).last().click();
  await waitDone(page);
  expect(names(await exportXml(page))).toEqual(before); // a pick that explains changes nothing
});

test('V4 panel properti berbahasa Indonesia saat UI Indonesia', async () => {
  const toggle = page.getByRole('button', { name: 'Tampilkan Panel Properti' });
  if (await toggle.count()) await toggle.click();
  await shapes(page).filter({ has: page.locator('.djs-visual rect') }).first().click({ force: true });
  await page.waitForTimeout(800);
  await shot(page, 'v4-panel');
  await expect(page.getByText('Umum', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('General', { exact: true })).toHaveCount(0);
});

test('V5 form dari chat awam, lalu jalankan alur dan workspace tetap setelah refresh', async () => {
  // V4 left a lane selected, which would scope the prompt to it: clear the selection like a person would.
  await page.keyboard.press('Escape');
  await page.mouse.click(900, 860);
  await prompt(page, 'tolong bikinin formnya dong buat yang isi pengajuan cuti, ada nama sama tanggal');
  console.log('V5 reply:', (await lastReply(page)).slice(0, 240));
  await shot(page, 'v5-forms');
  const offer = page.getByRole('button', { name: 'Buat form', exact: true }).first();
  if (await offer.count()) await offer.click();
  await page.waitForTimeout(2000);

  await shot(page, 'v5-after-offer');
  // "Buat form" opens the Forms workspace in edit mode and the AI drafts the forms one by one.
  const ws = page.getByLabel('Ruang kerja form');
  await expect(ws).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Menulis form/)).toHaveCount(0, { timeout: 150_000 });
  await shot(page, 'v5-form-drafted');
  const fields = await page.locator('main, body').first().innerText();
  console.log('V5 has "nama":', /nama/i.test(fields), '| has "tanggal":', /tanggal/i.test(fields));
  await page.reload();
  await page.waitForTimeout(2500);
  await shot(page, 'v5-after-reload');
  await expect(page.getByLabel('Ruang kerja form')).toBeVisible({ timeout: 15_000 }); // workspace memory
});

test('V6 jalankan alur (walkthrough) dari ruang kerja form', async () => {
  // "Jalankan alur" lives in the Forms workspace, where V5 left (and reloaded) the page.
  const run = page.getByRole('button', { name: 'Jalankan alur' });
  await expect(run).toBeVisible({ timeout: 20_000 });
  await run.click();
  await page.waitForTimeout(1500);
  await shot(page, 'v6-walk');
  await expect(page.locator('.djs-element.wk-current')).toBeVisible();
});
