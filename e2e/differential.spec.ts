import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FORCE_FULL_IMPORT_KEY, semanticMismatches } from '../src/lib/applyVerify';
import { importBpmnXml } from '../src/lib/bpmnImport';
import { FIXTURE, PARTICIPANT_MESSAGE_FIXTURE, chatLength, openApp, send, waitAssistant } from './helpers';

interface Scenario {
  name: string;
  fixture: string;
  prompts: string[];
}

const builtIn: Scenario[] = [
  { name: 'notify legal', fixture: FIXTURE, prompts: ['Add Notify Legal after the first task'] },
  { name: 'timer boundary', fixture: FIXTURE, prompts: ["Add a timer boundary to 'Manual check'"] },
  { name: 'data store', fixture: FIXTURE, prompts: ['Add a Billing DB data store'] },
  { name: 'loop task', fixture: FIXTURE, prompts: ['Add a Retry payment task'] },
  { name: 'conditional event', fixture: FIXTURE, prompts: ['Add a Check stock event'] },
  { name: 'group', fixture: FIXTURE, prompts: ['Add a Review group'] },
  { name: 'message flow', fixture: PARTICIPANT_MESSAGE_FIXTURE, prompts: ['Add a message flow back to Customer'] },
  { name: 'loop update', fixture: FIXTURE, prompts: ["Make 'Manual check' a loop"] },
  { name: 'boundary path', fixture: FIXTURE, prompts: ["Add a boundary with a path from 'Manual check'"] },
];

const regressionDir = path.resolve('e2e/fixtures/regressions');
const regressions: Scenario[] = fs
  .readdirSync(regressionDir)
  .filter((file) => file.endsWith('.json'))
  .map((file) => {
    const spec = JSON.parse(fs.readFileSync(path.join(regressionDir, file), 'utf8')) as {
      fixture: string;
      prompts: string[];
    };
    return {
      name: `regression ${file}`,
      fixture: path.resolve('e2e/fixtures', spec.fixture),
      prompts: spec.prompts,
    };
  });

async function run(page: Page, scenario: Scenario, forceFull: boolean) {
  if (forceFull) {
    await page.addInitScript((key) => localStorage.setItem(key, '1'), FORCE_FULL_IMPORT_KEY);
  }
  await openApp(page);
  await page.setInputFiles('input[type=file]', scenario.fixture);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v1')))
    .toBe(true);
  for (const prompt of scenario.prompts) {
    const before = await chatLength(page);
    await send(page, prompt);
    // Structural changes ask for confirmation first.
    const apply = page.getByRole('dialog').getByRole('button', { name: 'Apply change' });
    await Promise.race([apply.waitFor({ timeout: 20_000 }), waitAssistant(page, before)]).catch(() => {});
    if (await apply.isVisible()) await apply.click();
    await waitAssistant(page, before);
  }
  // Let the canvas finish applying the last graph before exporting.
  await page.waitForTimeout(500);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export BPMN' }).click(),
  ]);
  const file = await download.path();
  const xml = fs.readFileSync(file, 'utf8');
  const diagnostics = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.diagnostics.v1') || '[]'),
  );
  return { xml, diagnostics: diagnostics as { message: string; detail?: string }[] };
}

for (const scenario of [...builtIn, ...regressions]) {
  test(`differential: ${scenario.name}`, async ({ browser }) => {
    const normalPage = await (await browser.newContext({ acceptDownloads: true })).newPage();
    const normal = await run(normalPage, scenario, false);
    const fullPage = await (await browser.newContext({ acceptDownloads: true })).newPage();
    const full = await run(fullPage, scenario, true);

    const mismatches = await semanticMismatches(full.xml, (await importBpmnXml(normal.xml)).graph);
    expect(mismatches).toEqual([]);

    const fallbacks = normal.diagnostics.filter(
      (entry) =>
        entry.message === 'Incremental apply fallback' &&
        /incremental-(mismatch|threw)/.test(entry.detail ?? ''),
    );
    expect(fallbacks).toEqual([]);
  });
}
