import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page, type Route } from '@playwright/test';
import { MOCK_BASE_URL, MOTION_KEY } from '../../e2e/helpers';

// Shared helpers of the screenshot specs (readme.spec.ts, docs.spec.ts): the mock-LLM answers and the app start.

export const TEMPLATE = JSON.parse(fs.readFileSync(path.resolve('src/features/chat/templates/leave-request.json'), 'utf8'));

export type Lang = 'en' | 'id';

export const TEXT = {
  en: {
    prompt:
      'An employee files a leave request. The manager approves or rejects it. Leave of more than 5 days also needs HR approval, and then HR deducts the leave balance in the HRIS.',
    summary:
      'Created the leave request process with 3 lanes (Employee, Manager, HR): 13 steps and 14 connections. The manager decides first; leave of more than 5 days also goes to HR, which deducts the balance in the HRIS.',
    question: 'Who approves leave of more than 5 days?',
    answer:
      'The manager decides first. When the manager approves and the leave is longer than 5 days, the request goes to HR ("Approve long leave"). Shorter leave goes straight to "Deduct leave balance in HRIS".',
  },
  id: {
    prompt:
      'Karyawan mengajukan cuti. Atasan menyetujui atau menolak. Cuti lebih dari 5 hari juga perlu persetujuan HR, lalu HR memotong saldo cuti di HRIS.',
    summary:
      'Proses pengajuan cuti dibuat dengan 3 lajur (Karyawan, Atasan, HR): 13 langkah dan 14 alur. Atasan memutuskan lebih dulu; cuti lebih dari 5 hari juga masuk ke HR, yang memotong saldo di HRIS.',
    question: 'Siapa yang menyetujui cuti lebih dari 5 hari?',
    answer:
      'Atasan memutuskan lebih dulu. Jika atasan setuju dan cutinya lebih dari 5 hari, pengajuan masuk ke HR ("Setujui cuti panjang"). Cuti yang lebih singkat langsung ke "Potong saldo cuti di HRIS".',
  },
};

// The template holds `{ en, id }` texts; the model's reply holds plain strings.
export function localize(value: unknown, lang: Lang): unknown {
  if (Array.isArray(value)) return value.map((item) => localize(item, lang));
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    if (keys.length === 2 && keys.includes('en') && keys.includes('id')) return (value as Record<Lang, unknown>)[lang];
    return Object.fromEntries(keys.map((key) => [key, localize((value as Record<string, unknown>)[key], lang)]));
  }
  return value;
}

export function stream(content: string) {
  const base = { id: 'chatcmpl-shot', object: 'chat.completion.chunk', created: 1, model: 'mock' };
  const frame = (choice: object, extra: object = {}) => `data: ${JSON.stringify({ ...base, choices: [choice], ...extra })}\n\n`;
  return (
    frame({ index: 0, delta: { role: 'assistant', content }, finish_reason: null }) +
    frame({ index: 0, delta: {}, finish_reason: 'stop' }, { usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 } }) +
    'data: [DONE]\n\n'
  );
}

export async function answerCalls(page: Page, lang: Lang) {
  await page.route('**/v1/chat/completions', async (route: Route) => {
    const body = route.request().postDataJSON() as { system?: string; messages?: { role: string; content: unknown }[] };
    const system = [body.system ?? '', ...(body.messages ?? []).filter((m) => m.role === 'system').map((m) => String(m.content))].join('\n');
    const reply = system.includes('BPMN 2.0 process analyst')
      ? JSON.stringify({
          ...(localize(TEMPLATE.graph, lang) as object),
          description: TEXT[lang].summary,
          meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: TEXT[lang].prompt, editHistory: [] },
        })
      : system.includes('answer questions about an existing BPMN process')
        ? TEXT[lang].answer
        : null;
    if (reply === null) return route.fallback();
    return route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*', 'cache-control': 'no-cache' },
      body: stream(reply),
    });
  });
}

// Answers the calls whose system prompt holds `marker` with a fixed reply; every other call goes on.
export async function answerWith(page: Page, marker: string, reply: string) {
  await page.route('**/v1/chat/completions', async (route: Route) => {
    if (!route.request().postData()?.includes(marker)) return route.fallback();
    return route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*', 'cache-control': 'no-cache' },
      body: stream(reply),
    });
  });
}

// Same start as openApp in e2e/helpers.ts (mock provider, privacy notice accepted, motion off), but it does not wait for
// the English composer placeholder, so the Indonesian interface opens too.
export async function openApp(page: Page, extra: Record<string, unknown> = {}) {
  await page.addInitScript(([baseUrl, motionKey, more]) => {
    localStorage.setItem(motionKey as string, 'off');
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
          routerModels: [{ id: 'deepseek-chat', label: 'deepseek-chat' }],
          ...(more as object),
        },
        version: 0,
      }),
    );
    localStorage.removeItem('bpmn-studio.richGraph.v2');
    localStorage.removeItem('bpmn-studio.chat.v1');
  }, [MOCK_BASE_URL, MOTION_KEY, extra] as const);
  await page.goto('/');
  await expect(page.locator('.assistant-composer textarea')).toBeVisible();
  await page.selectOption('#model-float', 'deepseek-chat');
}

// Nothing may still move or load when the picture is taken.
export async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1200);
}

// The pad that pops up beside a selected shape would cover its neighbours and labels.
export async function hideContextPad(page: Page) {
  await page.addStyleTag({ content: '.djs-context-pad { display: none !important; }' });
}

export async function shot(page: Page, name: string, outDir: string) {
  await hideContextPad(page);
  await settle(page);
  fs.mkdirSync(outDir, { recursive: true });
  await page.screenshot({ path: path.join(outDir, `${name}.png`) });
}

// Closes the toasts and offers that float over the canvas (answer ready, create forms), so the picture holds none.
export async function clearNotices(page: Page) {
  const stack = page.getByTestId('notice-stack');
  for (let i = 0; i < 6 && (await stack.locator('button').count()) > 0; i += 1) {
    await stack.locator('> *').first().locator('button').last().click();
    await page.waitForTimeout(300);
  }
  await expect(stack.locator('button')).toHaveCount(0);
}

export async function fit(page: Page) {
  await page.getByRole('button', { name: /^(Fit to Screen|Sesuaikan ke Layar)$/ }).click();
  await page.waitForTimeout(500);
}

// The mock model drafts English forms; this answers the form-design call with the same fields in Indonesian.
export async function answerFormsInIndonesian(page: Page) {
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
