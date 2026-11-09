import path from 'node:path';
import { expect, test, type Page, type Route } from '@playwright/test';
import { submit } from '../../e2e/helpers';
import { clearNotices, fit, hideContextPad, openApp, shot as takeShot, stream } from './shots';

// Writes the screenshots of the docs page (public/docs) as PNG into .ai/docs-shots/ (or SHOTS_DIR). Run with
// `bun run screenshots:docs`, which then converts them to public/docs/img/*.webp. Indonesian interface, mock LLM.

const OUT = path.resolve(process.env.SHOTS_DIR || '.ai/docs-shots');
const DMN = path.resolve('scripts/screenshots/fixtures/leave-approval.id.dmn');
const C8_FILE = path.resolve('scripts/screenshots/fixtures/leave-c8.id.bpmn');

test.use({ locale: 'id-ID' });

// The mock model drafts English forms; this answers the form-design call with the same fields in Indonesian.
async function answerFormsInIndonesian(page: Page) {
  await page.route('**/v1/chat/completions', async (route: Route) => {
    const body = route.request().postDataJSON() as { system?: string; messages?: { role: string; content: unknown }[] };
    const system = [body.system ?? '', ...(body.messages ?? []).filter((m) => m.role === 'system').map((m) => String(m.content))].join('\n');
    if (!system.includes('You design the data-entry forms')) return route.fallback();
    const last = [...(body.messages ?? [])].reverse().find((m) => m.role === 'user');
    const user = typeof last?.content === 'string' ? last.content : JSON.stringify(last?.content ?? '');
    const outline = [...user.matchAll(/^T\d+ (\S+) "(.*)"/gm)].map((m) => m[1]);
    const write = user.match(/^\[WRITE\] (.+)$/m)?.[1].split(',').map((id) => id.trim());
    const forms = outline
      .filter((taskId) => !write || write.includes(taskId))
      .map((taskId) => ({
        taskId,
        fields:
          taskId === outline[0]
            ? [
                { key: 'fullName', kind: 'text', label: 'Nama lengkap', required: true, placeholder: 'mis. Rina Wijaya' },
                { key: 'leaveType', kind: 'select', label: 'Jenis cuti', required: true, options: [{ value: 'annual', label: 'Tahunan' }, { value: 'sick', label: 'Sakit' }, { value: 'other', label: 'Lainnya' }] },
                { key: 'startDate', kind: 'date', label: 'Tanggal mulai', required: true, width: 'half' },
                { key: 'endDate', kind: 'date', label: 'Tanggal selesai', required: true, width: 'half' },
                { key: 'reason', kind: 'textarea', label: 'Alasan', showIf: { field: 'leaveType', op: 'eq', value: 'other' } },
              ]
            : [
                { key: 'fullName', kind: 'display', label: 'Nama lengkap' },
                { key: 'approved', kind: 'boolean', label: 'Setujui pengajuan ini?', required: true },
                { key: 'managerNote', kind: 'textarea', label: 'Catatan', showIf: { field: 'approved', op: 'eq', value: false } },
              ],
      }));
    const variables = [
      { key: 'fullName', type: 'text', label: 'Nama lengkap' },
      { key: 'leaveType', type: 'enum', label: 'Jenis cuti' },
      { key: 'startDate', type: 'date', label: 'Tanggal mulai' },
      { key: 'endDate', type: 'date', label: 'Tanggal selesai' },
      { key: 'reason', type: 'text', label: 'Alasan' },
      { key: 'approved', type: 'boolean', label: 'Disetujui' },
      { key: 'managerNote', type: 'text', label: 'Catatan' },
    ];
    return route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*', 'cache-control': 'no-cache' },
      body: stream(JSON.stringify({ variables, forms })),
    });
  });
}

const shot = (page: Page, name: string) => takeShot(page, name, OUT);

async function templateLeave(page: Page, { clear = true } = {}) {
  await openApp(page);
  await page.getByRole('button', { name: /^Pengajuan cuti Karyawan/ }).click();
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]').first()).toBeVisible({ timeout: 15_000 });
  if (clear) {
    await clearNotices(page);
    await fit(page);
  }
}

async function firstVisit(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('bpmn-ai-storage', JSON.stringify({ state: { hasAcknowledgedPrivacy: true }, version: 0 }));
  });
  await page.goto('/');
  await expect(page.getByRole('dialog')).toBeVisible();
}

test('01-pengaturan-awal', async ({ page }) => {
  await firstVisit(page);
  await shot(page, '01-pengaturan-awal');
});

test('02-template', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await openApp(page);
  await expect(page.getByRole('heading', { name: 'Proses apa yang ingin Anda petakan?' })).toBeVisible();
  await shot(page, '02-template');
});

// A short process (2 lanes, 6 elements) for figure 03: it fits the canvas at a zoom where the labels stay readable on the docs page.
const SMALL = {
  prompt: 'Karyawan mengajukan cuti. Atasan menyetujui atau menolak.',
  summary: 'Proses pengajuan cuti dibuat dengan 2 lajur (Karyawan, Atasan): 6 langkah dan 5 alur. Atasan menyetujui atau menolak pengajuan.',
  question: 'Apa yang terjadi bila atasan menolak?',
  answer: 'Bila atasan menolak, proses berakhir di "Cuti ditolak". Bila atasan menyetujui, proses berakhir di "Cuti disetujui".',
  graph: {
    version: 1,
    process: { id: 'process_leave', name: 'Pengajuan cuti', kind: 'collaboration' },
    pools: [{ id: 'pool_leave', name: 'Pengajuan cuti' }],
    lanes: [
      { id: 'lane_employee', name: 'Karyawan', order: 0, poolId: 'pool_leave' },
      { id: 'lane_manager', name: 'Atasan', order: 1, poolId: 'pool_leave' },
    ],
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Perlu cuti', laneId: 'lane_employee' },
      { id: 't_form', type: 'bpmn:UserTask', name: 'Isi form cuti', laneId: 'lane_employee' },
      { id: 't_review', type: 'bpmn:UserTask', name: 'Tinjau pengajuan', laneId: 'lane_manager' },
      { id: 'g_ok', type: 'bpmn:ExclusiveGateway', name: 'Disetujui?', laneId: 'lane_manager' },
      { id: 'end_ok', type: 'bpmn:EndEvent', name: 'Cuti disetujui', laneId: 'lane_manager' },
      { id: 'end_no', type: 'bpmn:EndEvent', name: 'Cuti ditolak', laneId: 'lane_employee' },
    ],
    flows: [
      { id: 'f1', from: 'start', to: 't_form' },
      { id: 'f2', from: 't_form', to: 't_review' },
      { id: 'f3', from: 't_review', to: 'g_ok' },
      { id: 'f4', from: 'g_ok', to: 'end_ok', label: 'Ya' },
      { id: 'f5', from: 'g_ok', to: 'end_no', label: 'Tidak', default: true },
    ],
  },
};

async function answerSmallProcess(page: Page) {
  await page.route('**/v1/chat/completions', async (route: Route) => {
    const body = route.request().postDataJSON() as { system?: string; messages?: { role: string; content: unknown }[] };
    const system = [body.system ?? '', ...(body.messages ?? []).filter((m) => m.role === 'system').map((m) => String(m.content))].join('\n');
    const reply = system.includes('BPMN 2.0 process analyst')
      ? JSON.stringify({
          ...SMALL.graph,
          description: SMALL.summary,
          meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: SMALL.prompt, editHistory: [] },
        })
      : system.includes('answer questions about an existing BPMN process')
        ? SMALL.answer
        : null;
    if (reply === null) return route.fallback();
    return route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*', 'cache-control': 'no-cache' },
      body: stream(reply),
    });
  });
}

test('03-diagram-dari-chat', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await answerSmallProcess(page);
  await openApp(page);
  await submit(page, SMALL.prompt);
  await expect(page.locator('.djs-element[data-element-id="lane_manager"]').first()).toBeVisible({ timeout: 15_000 });
  await submit(page, SMALL.question);
  await expect(page.getByTestId('assistant-panel').getByText(SMALL.answer, { exact: true })).toBeVisible();
  await clearNotices(page);
  await fit(page);
  await page.waitForTimeout(500);
  await shot(page, '03-diagram-dari-chat');
});

test('04-ubah-lewat-chat', async ({ page }) => {
  await templateLeave(page);
  await hideContextPad(page);
  await page.locator('.djs-element[data-element-id="t_review"] .djs-hit').first().click({ force: true });
  await page.locator('.djs-element[data-element-id="g_ok"] .djs-hit').first().click({ force: true, modifiers: ['Shift'] });
  await expect(page.getByTestId('selection-chips')).toBeVisible();
  await page.locator('.assistant-composer textarea').fill('Tambahkan pengingat setelah 2 hari bila belum ada yang menjawab');
  await shot(page, '04-ubah-lewat-chat');
});

test('05-pengaturan-key', async ({ page }) => {
  await firstVisit(page);
  await page.getByLabel('API Key').fill('sk-contoh-isi-key-anda');
  await shot(page, '05-pengaturan-key');
});

test('06-form', async ({ page }) => {
  await answerFormsInIndonesian(page);
  // The offer to create forms is a notice, so it must stay.
  await templateLeave(page, { clear: false });
  await page.getByRole('button', { name: 'Buat form' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('review-apply').click();
  await expect(page.getByTestId('form-workspace')).toBeVisible();
  await page.getByTestId('form-field').nth(1).click({ timeout: 5_000 });
  await clearNotices(page);
  await shot(page, '06-form');
});

test('07-keputusan', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('decisions-button').click();
  await page.getByTestId('dmn-empty').waitFor();
  await page.setInputFiles('input[type=file]', DMN);
  await expect(page.getByTestId('dmn-host')).toHaveAttribute('data-status', 'ready');
  if (await page.getByTestId('dmn-view-decision').isEnabled()) await page.getByTestId('dmn-view-decision').click();
  await expect(page.locator('th[data-col-id]').first()).toBeVisible();
  await clearNotices(page);
  await shot(page, '07-keputusan');
});

test('08-dokumen-kebutuhan', async ({ page }) => {
  await templateLeave(page);
  await page.getByRole('button', { name: 'Ekspor', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Dokumen kebutuhan…' }).click();
  await expect(page.getByTestId('reqdoc-workspace')).toBeVisible();
  await expect(page.getByTestId('rd-paper')).toBeVisible();
  await clearNotices(page);
  await shot(page, '08-dokumen-kebutuhan');
});

test('09-video', async ({ page }) => {
  await answerFormsInIndonesian(page);
  await templateLeave(page, { clear: false });
  // The video is offered once the diagram has forms; the mock model drafts them.
  await page.getByRole('button', { name: 'Buat form' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('review-apply').click();
  await expect(page.getByTestId('form-workspace')).toBeVisible();
  await page.getByTitle('Kembali ke diagram').click();
  await expect(page.getByTestId('form-workspace')).toBeHidden();
  await clearNotices(page);
  await page.getByRole('button', { name: 'Ekspor', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Video penelusuran…' }).click();
  await expect(page.getByTestId('video-dialog')).toBeVisible();
  await expect(page.getByTestId('video-cost')).toBeVisible();
  await shot(page, '09-video');
});

test('10-menu-ekspor', async ({ page }) => {
  await templateLeave(page);
  await page.getByRole('button', { name: 'Ekspor', exact: true }).click();
  await expect(page.getByRole('menuitem').first()).toBeVisible();
  await shot(page, '10-menu-ekspor');
});

test('11-panel-properti', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', C8_FILE);
  await expect(page.getByTestId('engine-issue')).toHaveCount(2);
  await page.getByRole('button', { name: 'Tampilkan Panel Properti' }).click();
  await expect(page.locator('.bio-properties-panel').first()).toBeVisible();
  await page.getByTestId('engine-issue').filter({ hasText: 'Jalankan proses notifikasi' }).getByRole('button').first().click();
  await expect(page.locator('.bio-properties-panel-entry.has-error').first()).toBeVisible();
  await clearNotices(page);
  await shot(page, '11-panel-properti');
});
