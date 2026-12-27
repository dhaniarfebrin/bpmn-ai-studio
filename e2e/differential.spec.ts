import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FORCE_FULL_IMPORT_KEY, semanticMismatches } from '../src/lib/applyVerify';
import { importBpmnXml } from '../src/lib/bpmnImport';
import { FIXTURE, PARTICIPANT_MESSAGE_FIXTURE, arrangeByHand, chatLength, openApp, send, waitAssistant, exportAs } from './helpers';
import { storedEval } from './storage';

interface Scenario {
  name: string;
  fixture: string;
  prompts: string[];
  // True when the last prompt must patch the canvas incrementally (no fallback, no full import).
  expectIncremental: boolean;
}

interface Fallback {
  message: string;
  detail?: string;
}

const builtIn: Scenario[] = ([
  // The new task lands on an existing edge, so the layout policy lays the diagram out afresh (a full import).
  { name: 'notify legal', fixture: FIXTURE, prompts: ['Add Notify Legal after the first task'], expectIncremental: false },
  { name: 'timer boundary', fixture: FIXTURE, prompts: ["Add a timer boundary to 'Manual check'"] },
  { name: 'data store', fixture: FIXTURE, prompts: ['Add a Billing DB data store'] },
  { name: 'loop task', fixture: FIXTURE, prompts: ['Add a Retry payment task'] },
  { name: 'conditional event', fixture: FIXTURE, prompts: ['Add a Check stock event'] },
  { name: 'group', fixture: FIXTURE, prompts: ['Add a Review group'] },
  { name: 'message flow', fixture: PARTICIPANT_MESSAGE_FIXTURE, prompts: ['Add a message flow back to Customer'] },
  { name: 'delete and reconnect', fixture: FIXTURE, prompts: ["Delete 'Send notice' and join 'Choose' to 'Wait'."] },
  { name: 'loop update', fixture: FIXTURE, prompts: ["Make 'Manual check' a loop"] },
  { name: 'boundary path', fixture: FIXTURE, prompts: ["Add a boundary with a path from 'Manual check'"] },
] as (Omit<Scenario, 'expectIncremental'> & { expectIncremental?: boolean })[]).map((scenario) => ({
  expectIncremental: true,
  ...scenario,
}));

const regressionDir = path.resolve('e2e/fixtures/regressions');
const regressions: Scenario[] = fs
  .readdirSync(regressionDir)
  .filter((file) => file.endsWith('.json'))
  .map((file) => {
    let spec: { fixture?: unknown; prompts?: unknown; expectIncremental?: unknown };
    try {
      spec = JSON.parse(fs.readFileSync(path.join(regressionDir, file), 'utf8'));
    } catch (error) {
      throw new Error(`Invalid regression file ${file}: ${(error as Error).message}`, { cause: error });
    }
    if (typeof spec.fixture !== 'string') {
      throw new Error(`Regression ${file}: "fixture" must be a string`);
    }
    if (
      !Array.isArray(spec.prompts) ||
      spec.prompts.length === 0 ||
      !spec.prompts.every((prompt) => typeof prompt === 'string')
    ) {
      throw new Error(`Regression ${file}: "prompts" must be a non-empty string array`);
    }
    return {
      name: `regression ${file}`,
      fixture: path.resolve('e2e/fixtures', spec.fixture),
      prompts: spec.prompts as string[],
      expectIncremental: spec.expectIncremental !== false,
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
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2']))
    .toBe(true);
  // A diagram never arranged by hand gets a fresh layout (a full import) on a structural edit.
  // Mark it arranged, as a manual move would, so these scenarios keep exercising the in-place patch.
  await arrangeByHand(page);
  for (const [index, prompt] of scenario.prompts.entries()) {
    // A full importXML recreates the SVG and drops this marker; an incremental patch keeps the node.
    if (index === scenario.prompts.length - 1) {
      await page.evaluate(() => {
        const shape =
          document.querySelector('g.djs-element.djs-shape[data-element-id*="start"]') ??
          document.querySelector('g.djs-element.djs-shape[data-element-id]');
        shape?.setAttribute('data-diff-marker', '1');
      });
    }
    const before = await chatLength(page);
    await send(page, prompt);
    // Structural changes ask for confirmation first.
    const apply = page.getByRole('dialog').getByRole('button', { name: 'Apply change' });
    // The hand-moved shape makes a full import ask whether to keep its position.
    const preserve = page.getByRole('dialog').getByRole('button', { name: 'Apply and preserve positions' });
    await Promise.race([
      apply.waitFor({ timeout: 20_000 }),
      preserve.waitFor({ timeout: 20_000 }),
      waitAssistant(page, before),
    ]).catch(() => {});
    if (await apply.isVisible()) await apply.click();
    await preserve.click({ timeout: 3_000 }).catch(() => {});
    await waitAssistant(page, before);
  }
  // Let the canvas finish applying the last graph before exporting.
  await page.waitForTimeout(500);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    exportAs(page, 'BPMN'),
  ]);
  const file = await download.path();
  const xml = fs.readFileSync(file, 'utf8');
  const diagnostics = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-studio.diagnostics.v1'] || '[]'),
  );
  const markerSurvived = await page.evaluate(() => !!document.querySelector('[data-diff-marker="1"]'));
  return { xml, diagnostics: diagnostics as Fallback[], markerSurvived };
}

for (const scenario of [...builtIn, ...regressions]) {
  test(`differential: ${scenario.name}`, async ({ browser }) => {
    const normalContext = await browser.newContext({ acceptDownloads: true });
    const fullContext = await browser.newContext({ acceptDownloads: true });
    try {
      const normal = await run(await normalContext.newPage(), scenario, false);
      const full = await run(await fullContext.newPage(), scenario, true);

      const mismatches = await semanticMismatches(full.xml, (await importBpmnXml(normal.xml)).graph);
      expect(mismatches).toEqual([]);

      const fallbacks = normal.diagnostics.filter((entry) => entry.message === 'Incremental apply fallback');
      expect(fallbacks.filter((entry) => /incremental-(mismatch|threw)/.test(entry.detail ?? ''))).toEqual([]);
      if (scenario.expectIncremental) {
        expect(fallbacks).toEqual([]);
        expect(normal.markerSurvived, 'normal run should patch in place').toBe(true);
      }
      expect(full.markerSurvived, 'kill switch should force a full import').toBe(false);
    } finally {
      await normalContext.close();
      await fullContext.close();
    }
  });
}
