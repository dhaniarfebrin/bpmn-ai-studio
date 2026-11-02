import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page, type Route } from '@playwright/test';
import { MOCK_BASE_URL, MOTION_KEY, submit } from '../../e2e/helpers';

// Writes the README screenshots into docs/screenshots/ (or SHOTS_DIR). Run with `bun run screenshots`.
// The app runs against the mock LLM server of the e2e suite. Two calls are answered here, so the pictures show a real
// leave-request process and a real answer instead of the mock's placeholders: the diagram call returns the leave-request
// template as the model's reply, and the question call returns a fixed answer. Everything else goes to the mock.

const OUT = path.resolve(process.env.SHOTS_DIR || 'docs/screenshots');
const TEMPLATE = JSON.parse(fs.readFileSync(path.resolve('src/features/chat/templates/leave-request.json'), 'utf8'));
const DMN = path.resolve('scripts/screenshots/fixtures/leave-approval.dmn');
const C8_FILE = path.resolve('scripts/screenshots/fixtures/leave-c8.bpmn');

type Lang = 'en' | 'id';

const TEXT = {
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
function localize(value: unknown, lang: Lang): unknown {
  if (Array.isArray(value)) return value.map((item) => localize(item, lang));
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    if (keys.length === 2 && keys.includes('en') && keys.includes('id')) return (value as Record<Lang, unknown>)[lang];
    return Object.fromEntries(keys.map((key) => [key, localize((value as Record<string, unknown>)[key], lang)]));
  }
  return value;
}

function stream(content: string) {
  const base = { id: 'chatcmpl-shot', object: 'chat.completion.chunk', created: 1, model: 'mock' };
  const frame = (choice: object, extra: object = {}) => `data: ${JSON.stringify({ ...base, choices: [choice], ...extra })}\n\n`;
  return (
    frame({ index: 0, delta: { role: 'assistant', content }, finish_reason: null }) +
    frame({ index: 0, delta: {}, finish_reason: 'stop' }, { usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 } }) +
    'data: [DONE]\n\n'
  );
}

async function answerCalls(page: Page, lang: Lang) {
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

// Same start as openApp in e2e/helpers.ts (mock provider, privacy notice accepted, motion off), but it does not wait for
// the English composer placeholder, so the Indonesian interface opens too.
async function openApp(page: Page, extra: Record<string, unknown> = {}) {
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
async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1200);
}

// The pad that pops up beside a selected shape would cover its neighbours and labels.
async function hideContextPad(page: Page) {
  await page.addStyleTag({ content: '.djs-context-pad { display: none !important; }' });
}

async function shot(page: Page, name: string) {
  await hideContextPad(page);
  await settle(page);
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
}

// Closes the toasts and offers that float over the canvas (answer ready, create forms), so the picture holds none.
async function clearNotices(page: Page) {
  const stack = page.getByTestId('notice-stack');
  for (let i = 0; i < 6 && (await stack.locator('button').count()) > 0; i += 1) {
    await stack.locator('> *').first().locator('button').last().click();
    await page.waitForTimeout(300);
  }
  await expect(stack.locator('button')).toHaveCount(0);
}

async function fit(page: Page) {
  await page.getByRole('button', { name: /^(Fit to Screen|Sesuaikan ke Layar)$/ }).click();
  await page.waitForTimeout(500);
}

async function leaveRequestFromSentence(page: Page, lang: Lang) {
  await answerCalls(page, lang);
  await openApp(page);
  await submit(page, TEXT[lang].prompt);
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]').first()).toBeVisible({ timeout: 15_000 });
  await submit(page, TEXT[lang].question);
  await expect(page.getByTestId('assistant-panel').getByText(TEXT[lang].answer, { exact: true })).toBeVisible();
  await clearNotices(page);
  await fit(page);
}

test('diagram-en', async ({ page }) => {
  await leaveRequestFromSentence(page, 'en');
  await shot(page, 'diagram-en');
});

test.describe('Indonesian interface', () => {
  test.use({ locale: 'id-ID' });
  test('diagram-id', async ({ page }) => {
    await leaveRequestFromSentence(page, 'id');
    await shot(page, 'diagram-id');
  });
});

test('empty-state', async ({ page }) => {
  // Taller than the others so the whole list of templates fits above the composer.
  await page.setViewportSize({ width: 1440, height: 1100 });
  await openApp(page);
  await expect(page.getByRole('heading', { name: 'What process do you want to map?' })).toBeVisible();
  await shot(page, 'empty-state');
});

test('settings', async ({ page }) => {
  // A first visit: the privacy notice accepted, no key yet, so Settings opens on the default provider.
  await page.addInitScript(() => {
    localStorage.setItem('bpmn-ai-storage', JSON.stringify({ state: { hasAcknowledgedPrivacy: true }, version: 0 }));
  });
  await page.goto('/');
  await expect(page.getByRole('dialog')).toBeVisible();
  await shot(page, 'settings');
});

async function leaveRequestTemplate(page: Page) {
  await openApp(page);
  await page.getByRole('button', { name: /^Leave request/ }).click();
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]').first()).toBeVisible({ timeout: 15_000 });
}

test('forms', async ({ page }) => {
  await leaveRequestTemplate(page);
  // The mock model drafts the forms; Apply keeps them.
  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('review-apply').click();
  // Applying the drafts opens the form workspace on the first task.
  await expect(page.getByTestId('form-workspace')).toBeVisible();
  await expect(page.getByTestId('form-task-name')).toHaveText('Fill in leave form');
  await page.getByTestId('form-field').nth(1).click({ timeout: 5_000 });
  await clearNotices(page);
  await shot(page, 'forms');
});

test('decisions', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('decisions-button').click();
  await page.getByTestId('dmn-empty').waitFor();
  await page.setInputFiles('input[type=file]', DMN);
  await expect(page.getByTestId('dmn-host')).toHaveAttribute('data-status', 'ready');
  if (await page.getByTestId('dmn-view-decision').isEnabled()) await page.getByTestId('dmn-view-decision').click();
  await expect(page.locator('th[data-col-id]').first()).toBeVisible();
  await clearNotices(page);
  await shot(page, 'decisions');
});

test('properties', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', C8_FILE);
  await expect(page.getByTestId('engine-issue')).toHaveCount(2);
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  await expect(page.locator('.bio-properties-panel').first()).toBeVisible();
  // "Show" selects the step of the check and opens the field it is about.
  await page.getByTestId('engine-issue').filter({ hasText: 'Run notification process' }).getByRole('button', { name: 'Show' }).click();
  await expect(page.locator('.bio-properties-panel-entry.has-error').first()).toBeVisible();
  await clearNotices(page);
  await shot(page, 'properties');
});

test('selection', async ({ page }) => {
  await leaveRequestTemplate(page);
  await clearNotices(page);
  await fit(page);
  await hideContextPad(page);
  await page.locator('.djs-element[data-element-id="t_review"] .djs-hit').first().click({ force: true });
  await page.locator('.djs-element[data-element-id="g_ok"] .djs-hit').first().click({ force: true, modifiers: ['Shift'] });
  await expect(page.getByTestId('selection-chips')).toContainText('Review request');
  await expect(page.getByTestId('selection-chips')).toContainText('Approved by manager?');
  await page.locator('.assistant-composer textarea').fill('Add a reminder after 2 days if nobody answered');
  await shot(page, 'selection');
});
