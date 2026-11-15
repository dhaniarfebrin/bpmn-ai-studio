import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';

// v0.19.0 edit-vs-answer routing, run against a real model in the Indonesian UI on the leave-request template.
// Advice, review and analysis prompts must answer and leave the diagram unchanged; clear edit commands must edit.
// The key comes only from env LIVE_E2E_KEY and is never written to a file.
//   LIVE_E2E_KEY=<DeepSeek key> bunx playwright test -c e2e/live/playwright.v019.config.ts
const KEY = process.env.LIVE_E2E_KEY || '';
const OUT = process.env.LIVE_E2E_OUT || path.join(os.tmpdir(), 'bpmn-v019');
const GEN_TIMEOUT = 120_000;
const promptBox = 'textarea[placeholder^="Jelaskan"], textarea[placeholder^="Tanyakan"]';

let ctx: BrowserContext;
let page: Page;

const assistant = (p: Page) => p.getByRole('region', { name: 'Asisten' });
const aiLabels = (p: Page) => assistant(p).getByText('AI', { exact: true });
const lastReply = async (p: Page) =>
  (await aiLabels(p).last().locator('xpath=..').innerText()).replace(/^AI\s*/, '');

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

async function prompt(p: Page, text: string) {
  const before = await aiLabels(p).count();
  const box = p.locator(promptBox);
  await box.fill(text);
  await box.press('Enter');
  await expect.poll(() => aiLabels(p).count(), { timeout: GEN_TIMEOUT }).toBeGreaterThan(before);
  await waitDone(p);
  await p.waitForTimeout(2000);
}

async function exportXml(p: Page) {
  await p.getByRole('button', { name: 'Ekspor', exact: true }).click();
  const [dl] = await Promise.all([
    p.waitForEvent('download'),
    p.getByRole('menuitem', { name: 'Ekspor BPMN' }).click(),
  ]);
  return fs.readFileSync((await dl.path())!, 'utf8');
}
const names = (xml: string) =>
  Array.from(xml.matchAll(/<bpmn:\w+ [^>]*?name="([^"]*)"/g)).map((m) => m[1]).sort();

async function pickTemplate(p: Page, title: string) {
  await p.locator('button', { has: p.getByText(title, { exact: true }) }).first().click();
  const confirm = p.getByRole('button', { name: 'Ganti dengan template' });
  if (await confirm.count()) await confirm.click();
  await p.waitForTimeout(1500);
}

const ADVICE = [
  'kasih saran perbaikan untuk proses ini',
  'review diagram ini',
  'analisa bottleneck proses ini',
  'rangkum proses ini',
  'bagus nggak alurnya',
  'suggest improvements for this process',
  'menurutmu apa yang kurang dari proses ini',
  'tolong cek apakah alurnya sudah benar',
];

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  expect(KEY, 'set LIVE_E2E_KEY').not.toBe('');
  fs.mkdirSync(OUT, { recursive: true });
  ctx = await browser.newContext({ acceptDownloads: true, locale: 'id-ID', viewport: { width: 1440, height: 900 } });
  page = await ctx.newPage();
});

test.afterAll(async () => {
  await ctx?.close();
});

test('R0 buka app, pasang key DeepSeek, muat template Pengajuan cuti', async () => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Saya mengerti' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: /^(Change|Ubah)$/ }).click();
  await dlg.locator('#provider').selectOption('deepseek');
  await dlg.locator('#api-key').fill(KEY);
  await dlg.getByRole('button', { name: 'Hubungkan' }).click();
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 30_000 });
  await pickTemplate(page, 'Pengajuan cuti');
  const xml = await exportXml(page);
  fs.writeFileSync(path.join(OUT, 'r0-template.bpmn'), xml);
  expect(names(xml).length).toBeGreaterThan(4);
});

for (const text of ADVICE) {
  test(`R1 jawab, jangan edit: "${text}"`, async () => {
    const before = names(await exportXml(page));
    await prompt(page, text);
    const reply = await lastReply(page);
    const after = names(await exportXml(page));
    console.log(`R1 "${text}" -> ${reply.slice(0, 140).replace(/\s+/g, ' ')}`);
    await page.screenshot({ path: path.join(OUT, `r1-${ADVICE.indexOf(text)}.png`) });
    expect(after, 'the diagram must not change').toEqual(before);
    expect(reply.trim().length).toBeGreaterThan(20);
    expect(reply).not.toContain('Apa yang perlu diubah');
  });
}

test('R2 perintah edit yang jelas mengubah diagram', async () => {
  const before = names(await exportXml(page));
  await prompt(page, 'tambahkan langkah cek dokumen setelah pengajuan');
  const after = names(await exportXml(page));
  console.log('R2 added:', JSON.stringify(after.filter((n) => !before.includes(n))));
  await page.screenshot({ path: path.join(OUT, 'r2-edit.png') });
  expect(after).not.toEqual(before);
});

test('R3 campuran analisa lalu edit: dicatat, tidak di-assert', async () => {
  const before = names(await exportXml(page));
  await prompt(page, 'analisa proses ini lalu tambahkan langkah yang kurang');
  const after = names(await exportXml(page));
  console.log(
    'R3 mixed ->',
    after.join('|') === before.join('|') ? 'ANSWERED, diagram unchanged' : `EDITED, added ${JSON.stringify(after.filter((n) => !before.includes(n)))}`,
  );
});

test('R4 perintah hapus yang ambigu (s14): dicatat', async () => {
  const before = names(await exportXml(page));
  await prompt(page, 'hapus aja yg terakhir');
  const reply = await lastReply(page);
  const after = names(await exportXml(page));
  console.log(
    'R4 s14 ->',
    after.join('|') === before.join('|') ? `UNCHANGED, reply: ${reply.slice(0, 200).replace(/\s+/g, ' ')}` : `EDITED, removed ${JSON.stringify(before.filter((n) => !after.includes(n)))}`,
  );
});
