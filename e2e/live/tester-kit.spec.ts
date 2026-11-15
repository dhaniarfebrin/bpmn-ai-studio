import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';

// Walks the tester tasks of public/docs/index.html (source: docs/TESTER-KIT.id.md) as a tester would,
// in the Indonesian UI. Keyless steps always run; steps that call the model run only when
// LIVE_E2E_KEY is set (read from env only, never written to a file).
//   bunx playwright test -c e2e/live/playwright.tester-kit.config.ts
//   LIVE_E2E_KEY=<DeepSeek key> bunx playwright test -c e2e/live/playwright.tester-kit.config.ts
const KEY = process.env.LIVE_E2E_KEY || '';
const OUT = process.env.LIVE_E2E_OUT || path.join(os.tmpdir(), 'bpmn-tester-kit');
const GEN_TIMEOUT = 120_000;
const promptBox = 'textarea[placeholder^="Jelaskan"], textarea[placeholder^="Tanyakan"]';

let ctx: BrowserContext;
let page: Page;
const consoleErrors: string[] = [];

const shot = (p: Page, name: string) => p.screenshot({ path: path.join(OUT, `${name}.png`) });
// Chat history lives under a per-diagram storage key, so completion is read from the panel instead.
const aiLabels = (p: Page) => p.getByRole('region', { name: 'Asisten' }).getByText('AI', { exact: true });
const lastReply = async (p: Page) =>
  (await aiLabels(p).last().locator('xpath=..').innerText()).replace(/^AI\s*/, '');

async function prompt(p: Page, text: string) {
  const before = await aiLabels(p).count();
  const box = p.locator(promptBox);
  await box.fill(text);
  await box.press('Enter');
  await expect.poll(() => aiLabels(p).count(), { timeout: GEN_TIMEOUT }).toBeGreaterThan(before);
  // The AI row appears with a progress status while it works; the input is disabled until the reply is done.
  await expect(box).toBeEnabled({ timeout: GEN_TIMEOUT });
  await expect(p.getByRole('region', { name: 'Asisten' }).getByRole('status')).toHaveCount(0, { timeout: GEN_TIMEOUT });
  await p.waitForTimeout(2500);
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

async function pickTemplate(p: Page, title: string) {
  await p.locator('button', { has: p.getByText(title, { exact: true }) }).first().click();
  const confirm = p.getByRole('button', { name: 'Ganti dengan template' });
  if (await confirm.count()) await confirm.click();
  await p.waitForTimeout(1500);
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  fs.mkdirSync(OUT, { recursive: true });
  ctx = await browser.newContext({
    acceptDownloads: true,
    locale: 'id-ID',
    viewport: { width: 1440, height: 900 },
  });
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

test('K0 first run is Indonesian: onboarding, then the empty assistant offers templates', async () => {
  await page.goto('/');
  await expect(page.getByRole('dialog')).toContainText('Sebelum mulai');
  await page.getByRole('button', { name: 'Saya mengerti' }).click();
  const settings = page.getByRole('dialog');
  await expect(settings).toContainText('Hubungkan AI Anda');
  await shot(page, 'k0-settings');
  expect(await settings.locator('#api-key').count()).toBe(1);
  await settings.getByRole('button', { name: /^(Change|Ubah)$/ }).click(); // the provider select sits behind "Ubah"
  expect(await settings.locator('#provider').count()).toBe(1);
  // Batal closes the dialog without a key and lands on the empty canvas, where the templates are.
  await settings.getByRole('button', { name: 'Batal' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('K1 docs link in the top bar opens the guide', async () => {
  const link = page.locator('a[href="/docs/"]');
  await expect(link).toHaveAttribute('aria-label', 'Panduan');
  await expect(link).toHaveAttribute('target', '_blank');
});

test('K2 template Pengajuan cuti loads without a key and shows the 5-day rule', async () => {
  await expect(page.getByText('Atau mulai dari template')).toBeVisible();
  await pickTemplate(page, 'Pengajuan cuti');
  const xml = await exportXml(page);
  fs.writeFileSync(path.join(OUT, 'k2-template.bpmn'), xml);
  expect(names(xml)).toContain('Lebih dari 5 hari?');
  await shot(page, 'k2-template');
});

test('S0 key: DeepSeek via Pengaturan', async () => {
  test.skip(!KEY, 'set LIVE_E2E_KEY to run the model steps');
  const dlg = page.getByRole('dialog');
  if (!(await dlg.count())) await page.getByRole('button', { name: 'Pengaturan' }).first().click();
  // First run shows the wizard (provider behind Ubah); the gear opens Settings > AI (provider already visible).
  const change = page.getByRole('dialog').getByRole('button', { name: /^(Change|Ubah)$/ });
  if (await change.count()) await change.click();
  await page.getByRole('dialog').locator('#provider').selectOption('deepseek');
  await page.getByRole('dialog').locator('#api-key').fill(KEY);
  await page.getByRole('dialog').getByRole('button', { name: /^(Hubungkan|Simpan)$/ }).click();
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator(promptBox)).toBeVisible();
});

test('T1 buat proses pengajuan cuti', async () => {
  test.skip(!KEY, 'needs LIVE_E2E_KEY');
  await newDiagram(page, 'Tugas 1-5');
  await prompt(page, 'Buat proses pengajuan cuti karyawan');
  const xml = await exportXml(page);
  fs.writeFileSync(path.join(OUT, 't1.bpmn'), xml);
  expect(names(xml).length).toBeGreaterThanOrEqual(4);
  await shot(page, 't1');
});

test('T2 tambah langkah verifikasi dokumen oleh HR', async () => {
  test.skip(!KEY, 'needs LIVE_E2E_KEY');
  const before = names(await exportXml(page));
  await prompt(page, 'Tambahkan langkah verifikasi dokumen oleh HR sebelum persetujuan');
  const after = names(await exportXml(page));
  const added = after.filter((n) => !before.includes(n));
  console.log('T2 added:', JSON.stringify(added));
  expect(added.some((n) => /verifikasi/i.test(n))).toBe(true);
  await shot(page, 't2');
});

test('T3 tanya: siapa yang menyetujui cuti lebih dari 5 hari', async () => {
  test.skip(!KEY, 'needs LIVE_E2E_KEY');
  const before = names(await exportXml(page));
  await prompt(page, 'Siapa yang menyetujui cuti lebih dari 5 hari?');
  const reply = await lastReply(page);
  console.log('T3 reply:', reply.slice(0, 300));
  expect(reply.length).toBeGreaterThan(10);
  expect(names(await exportXml(page))).toEqual(before);
  await shot(page, 't3');
});

test('T4 batalkan lalu ulangi perubahan AI', async () => {
  test.skip(!KEY, 'needs LIVE_E2E_KEY');
  const withStep = names(await exportXml(page));
  await page.getByRole('button', { name: /^Batalkan perubahan AI/ }).click();
  const restore = page.getByRole('dialog');
  if (await restore.count()) await restore.getByRole('button', { name: /Pulihkan/ }).click();
  await page.waitForTimeout(1500);
  const undone = names(await exportXml(page));
  console.log('T4 undone:', undone.length, 'vs', withStep.length);
  expect(undone.length).not.toBe(withStep.length);
  await page.getByRole('button', { name: 'Ulangi perubahan AI' }).click();
  await page.waitForTimeout(1500);
  expect(names(await exportXml(page)).length).toBe(withStep.length);
  await shot(page, 't4');
});

test('T5 ekspor PNG', async () => {
  test.skip(!KEY, 'needs LIVE_E2E_KEY');
  await page.getByRole('button', { name: 'Ekspor', exact: true }).click();
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Ekspor PNG' }).click(),
  ]);
  const file = (await dl.path())!;
  expect(fs.statSync(file).size).toBeGreaterThan(2000);
  expect(fs.readFileSync(file).subarray(1, 4).toString()).toBe('PNG');
});

test('T6 stakeholder: ubah batas 5 hari jadi 3 hari lewat chat', async () => {
  test.skip(!KEY, 'needs LIVE_E2E_KEY');
  await newDiagram(page, 'Tugas 6');
  await pickTemplate(page, 'Pengajuan cuti');
  const before = names(await exportXml(page));
  expect(before).toContain('Lebih dari 5 hari?');
  await prompt(page, 'Aturannya: cuti lebih dari 3 hari yang perlu persetujuan HR, bukan 5 hari. Perbaiki diagramnya.');
  const after = names(await exportXml(page));
  console.log('T6 changed:', JSON.stringify(after.filter((n) => !before.includes(n))), '| removed:', JSON.stringify(before.filter((n) => !after.includes(n))));
  await shot(page, 't6');
  expect(after).not.toContain('Lebih dari 5 hari?');
  expect(after.some((n) => /3 hari/.test(n))).toBe(true);
});
