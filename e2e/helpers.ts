import path from 'node:path';
import { expect, type Page } from '@playwright/test';

export const FIXTURE = path.resolve('e2e/fixtures/coverage-valid.bpmn');
export const NESTED_BOUNDARY_FIXTURE = path.resolve('e2e/fixtures/nested-boundary.bpmn');
export const TRANSACTION_FIXTURE = path.resolve('e2e/fixtures/transaction.bpmn');
export const EVENT_SUBPROCESS_FIXTURE = path.resolve('e2e/fixtures/event-subprocess.bpmn');
export const PARTICIPANT_MESSAGE_FIXTURE = path.resolve('e2e/fixtures/participant-message.bpmn');
export const NESTED_LANES_FIXTURE = path.resolve('e2e/fixtures/nested-lanes.bpmn');
// A participant shape has its pool's id: `pool_*` for the pools the mock model makes, `Pool_*` for the
// one the app adds for a process, `Participant_1` for the implicit pool of a diagram with only lanes.
export const PARTICIPANT_SELECTOR = ['Participant', 'pool_', 'Pool_']
  .map((prefix) => `g.djs-shape[data-element-id^="${prefix}"]`)
  .join(', ');
// The `/w<n>` prefix gives each worker its own request counters in the shared mock.
export const MOCK_BASE_URL = `http://127.0.0.1:${process.env.MOCK_LLM_PORT || 4321}/w${process.env.TEST_WORKER_INDEX ?? 0}/v1`;

// Test-only switch read by the reveal (src/features/bpmn/reveal/captureBefore.ts): 'off' draws the diagram at once.
export const MOTION_KEY = 'bpmn-studio.debug.motion';

// `motion: true` leaves the reveal on, for the specs that test it.
export async function openApp(page: Page, { motion = false }: { motion?: boolean } = {}) {
  await page.addInitScript(([baseUrl, motionKey, motionOn]) => {
    if (motionOn) localStorage.removeItem(motionKey);
    else localStorage.setItem(motionKey, 'off');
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
    localStorage.removeItem('bpmn-studio.richGraph.v2');
    localStorage.removeItem('bpmn-studio.chat.v1');
  }, [MOCK_BASE_URL, MOTION_KEY, motion] as const);
  await page.goto('/');
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeVisible();
  await page.selectOption('#model-float', 'mock');
}

export async function importCoverage(page: Page) {
  await page.setInputFiles('input[type=file]', FIXTURE);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v2')))
    .toBe(true);
}

export async function send(page: Page, text: string) {
  // Not by placeholder: it changes while something is selected on the canvas.
  const input = page.locator('.assistant-composer textarea');
  await input.fill(text);
  await input.press('Enter');
}

export async function chatLength(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('bpmn-studio.chat.v1') || '[]').length);
}

export async function waitAssistant(page: Page, before: number) {
  await page.waitForFunction(
    (length) => {
      const chat = JSON.parse(localStorage.getItem('bpmn-studio.chat.v1') || '[]');
      return chat.length > length && chat[chat.length - 1]?.role === 'assistant';
    },
    before,
    { timeout: 20_000 },
  );
}

export async function submit(page: Page, text: string) {
  const before = await chatLength(page);
  await send(page, text);
  await waitAssistant(page, before);
}

// Export lives in the top bar's Export menu: open it, then pick the format.
export async function exportAs(page: Page, format: 'BPMN' | 'SVG' | 'PNG') {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('menuitem', { name: `Export ${format}` }).click();
}

// Reset lives in the diagram menu (the name in the top bar). `confirm` presses the dialog's own button too.
export async function openResetConfirm(page: Page) {
  await page.getByRole('button', { name: 'Open diagrams' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset Diagram' }).click();
}

export async function resetDiagram(page: Page) {
  await openResetConfirm(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Reset Diagram' }).click();
}
