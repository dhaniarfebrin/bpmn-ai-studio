import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { expect, test, type Page } from '@playwright/test';
import {
  chatLength,
  FIXTURE,
  importCoverage,
  openApp,
  resetDiagram,
  waitAssistant,
} from './helpers';

// The requirements document (PRD / SRS), the parts that need no model: opening it from the Export menu, the template and
// language switches, section switches, edits that survive a reload and go Outdated when the diagram changes, the three
// downloads, and print. The leave request template is the diagram; its forms come from the mock model.
// Run with `E2E_PORT=5310 MOCK_LLM_PORT=4510 bunx playwright test e2e/reqdoc.spec.ts --output=/tmp/pw-reqdoc`.
// The AI narrative runs against the mock model (e2e/mock-llm-server.mjs): Write with AI proposes a draft per section,
// Apply stores it, Discard drops it. A diagram imported as `mock-reqdoc-<marker>.bpmn` carries the marker in its original
// request, which the mock reads (numbers it must not invent, a slow reply).
// Set REQDOC_SHOT_DIR to write the screenshots of the workspace at 1440 and 1024, and of the AI draft.
const SHOT_DIR = process.env.REQDOC_SHOT_DIR;

const workspace = (page: Page) => page.getByTestId('reqdoc-workspace');
const paper = (page: Page) => page.getByTestId('rd-paper');
const section = (page: Page, id: string) => page.getByTestId(`rd-section-${id}`);
const title = (page: Page) => paper(page).getByRole('heading', { level: 1 });

async function openLeaveRequest(page: Page) {
  await openApp(page);
  await page.getByRole('button', { name: /^Leave request/ }).click();
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]')).toBeVisible({
    timeout: 15_000,
  });
}

async function openDoc(page: Page) {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Requirements document…' }).click();
  await expect(workspace(page)).toBeVisible();
  await expect(title(page)).toBeVisible();
}

async function closeDoc(page: Page) {
  await page.getByTestId('rd-done').click();
  await expect(workspace(page)).toBeHidden();
}

/** The app drops the stored diagram on every load (see openApp); put the stored keys back first, then reload. */
async function reloadKeepingDiagram(page: Page) {
  const keys = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
  await page.addInitScript((saved) => {
    for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
  }, keys);
  await page.reload();
  await expect(page.locator('.djs-element').first()).toBeVisible({ timeout: 15_000 });
}

/** Applies the forms of the mock model to the leave request, then closes the workspace. */
async function applyForms(page: Page) {
  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('review-apply').click();
  await page.getByTestId('form-done').click();
  await expect(page.getByTestId('form-workspace')).toBeHidden();
}

async function downloadText(page: Page, testId: string): Promise<{ name: string; text: string }> {
  const pending = page.waitForEvent('download');
  await page.getByTestId(testId).click();
  const file = await pending;
  return {
    name: file.suggestedFilename(),
    text: await readFile((await file.path()) as string, 'utf8'),
  };
}

/** Imports the coverage diagram under a file name; the name reaches the model as the original request. */
async function importAs(page: Page, name: string) {
  await page.setInputFiles('input[type=file]', {
    name,
    mimeType: 'application/xml',
    buffer: fs.readFileSync(FIXTURE),
  });
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v2')))
    .toBe(true);
}

const storedAi = (page: Page) =>
  page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('bpmn-studio.reqdoc.v1'));
    const record = key ? JSON.parse(localStorage.getItem(key) as string) : {};
    return Object.keys(record.sections ?? {}).filter((id) => record.sections[id].ai);
  });

async function aiShot(page: Page, name: string) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, name) });
}

const readiness = async (page: Page, id: 'confirm' | 'questions' | 'outdated') =>
  Number((await page.getByTestId(`rd-ready-${id}`).locator('b').textContent()) ?? 'NaN');

test('opens from the Export menu on the PRD, shows what is to confirm, and Done returns to the diagram', async ({
  page,
}) => {
  await openLeaveRequest(page);
  await openDoc(page);

  await expect(page.getByTestId('rd-template-prd')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('rd-lang-en')).toHaveAttribute('aria-pressed', 'true');
  await expect(title(page)).toHaveText('Leave request: product requirements');
  await expect(section(page, 'summary')).toBeVisible();
  await expect(section(page, 'questions').getByText('to confirm').first()).toBeVisible();
  expect(await readiness(page, 'confirm')).toBeGreaterThan(5);
  expect(await readiness(page, 'questions')).toBeGreaterThan(2);
  expect(await readiness(page, 'outdated')).toBe(0);
  // The app's top bar yields to the workspace.
  await expect(page.getByTestId('app-header')).toBeHidden();

  await closeDoc(page);
  await expect(page.getByTestId('app-header')).toBeVisible();

  await openDoc(page);
  await page.keyboard.press('Escape');
  await expect(workspace(page)).toBeHidden();
});

test('the Export menu item is disabled without a diagram', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Requirements document…' })).toBeDisabled();
});

test('switches between PRD and SRS and between English and Indonesian, and keeps both after a reload', async ({
  page,
}) => {
  await openLeaveRequest(page);
  await openDoc(page);

  await expect(section(page, 'traceability')).toHaveCount(0);
  await page.getByTestId('rd-template-srs').click();
  await expect(title(page)).toHaveText('Leave request: software requirements specification');
  await expect(section(page, 'traceability')).toBeVisible();
  await expect(
    section(page, 'traceability').getByRole('columnheader', { name: 'Element id' })
  ).toBeVisible();
  await expect(section(page, 'traceability').locator('code').first()).toBeVisible();

  await page.getByTestId('rd-lang-id').click();
  await expect(title(page)).toHaveText('Leave request: spesifikasi kebutuhan perangkat lunak');
  await expect(section(page, 'traceability').getByRole('heading', { level: 2 })).toContainText(
    'Matriks keterlacakan'
  );
  await expect(page.getByTestId('rd-lang-id')).toHaveAttribute('aria-pressed', 'true');

  await closeDoc(page);
  await reloadKeepingDiagram(page);
  await openDoc(page);
  await expect(page.getByTestId('rd-template-srs')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('rd-lang-id')).toHaveAttribute('aria-pressed', 'true');
  await expect(title(page)).toHaveText('Leave request: spesifikasi kebutuhan perangkat lunak');
});

test('a section can be switched off and on, and the choice stays after a reload', async ({
  page,
}) => {
  await openLeaveRequest(page);
  await openDoc(page);
  await page.getByTestId('rd-template-srs').click();

  const before = await readiness(page, 'confirm');
  await expect(section(page, 'nfr')).toBeVisible();
  await page.getByTestId('rd-toggle-nfr').uncheck();
  await expect(section(page, 'nfr')).toHaveCount(0);
  expect(await readiness(page, 'confirm')).toBeLessThan(before);

  await closeDoc(page);
  await reloadKeepingDiagram(page);
  await openDoc(page);
  await expect(page.getByTestId('rd-toggle-nfr')).not.toBeChecked();
  await expect(section(page, 'nfr')).toHaveCount(0);
  await page.getByTestId('rd-toggle-nfr').check();
  await expect(section(page, 'nfr')).toBeVisible();
  expect(await readiness(page, 'confirm')).toBe(before);
});

test('an edited section replaces the generated text, survives a reload, and resets', async ({
  page,
}) => {
  await openLeaveRequest(page);
  await openDoc(page);

  await section(page, 'users').hover();
  await page.getByTestId('rd-edit-users').click();
  const editor = page.getByTestId('rd-editor-users');
  await expect(editor).toHaveValue(/- /);
  await editor.fill('Employees ask for leave.\n- Managers decide\n- HR keeps the balance');
  await page.getByTestId('rd-save-users').click();

  await expect(section(page, 'users').getByText('Employees ask for leave.')).toBeVisible();
  await expect(section(page, 'users').getByRole('listitem')).toHaveText([
    'Managers decide',
    'HR keeps the balance',
  ]);
  await expect(page.getByTestId('rd-edited-users')).toBeVisible();
  await expect(page.getByTestId('rd-outdated-users')).toHaveCount(0);

  await closeDoc(page);
  await reloadKeepingDiagram(page);
  await openDoc(page);
  await expect(section(page, 'users').getByText('Employees ask for leave.')).toBeVisible();
  await expect(page.getByTestId('rd-edited-users')).toBeVisible();

  await page.getByTestId('rd-edit-users').click();
  await page.getByTestId('rd-reset-users').click();
  await expect(page.getByTestId('rd-edited-users')).toHaveCount(0);
  await expect(section(page, 'users').getByText('Employees ask for leave.')).toHaveCount(0);
});

test('the cover fields show on the page and in the Markdown, and stay after a reload', async ({
  page,
}) => {
  await openLeaveRequest(page);
  await openDoc(page);

  await page.getByTestId('rd-field-client').fill('Acme Corp');
  await page.getByTestId('rd-field-title').fill('Leave handling');
  await page.getByTestId('rd-field-version').fill('1.2');
  await page.getByTestId('rd-field-version').press('Enter');
  await expect(title(page)).toHaveText('Leave handling');
  await expect(paper(page).locator('.rd-meta')).toContainText('Acme Corp');
  await expect(paper(page).locator('.rd-meta')).toContainText('1.2');

  const md = await downloadText(page, 'rd-markdown');
  expect(md.text.startsWith('# Leave handling\n')).toBe(true);
  expect(md.text).toContain('- **Client:** Acme Corp');
  expect(md.text).toContain('- **Version:** 1.2');

  await closeDoc(page);
  await reloadKeepingDiagram(page);
  await openDoc(page);
  await expect(page.getByTestId('rd-field-client')).toHaveValue('Acme Corp');
  await expect(title(page)).toHaveText('Leave handling');
});

test('an edit goes Outdated when the diagram changes, and Keep clears the mark', async ({
  page,
}) => {
  await openApp(page);
  await importCoverage(page);
  await openDoc(page);
  await page.getByTestId('rd-template-srs').click();

  await page.getByTestId('rd-edit-journey').click();
  await page.getByTestId('rd-editor-journey').fill('The system does what the diagram says.');
  await page.getByTestId('rd-save-journey').click();
  await expect(page.getByTestId('rd-edited-journey')).toBeVisible();
  await expect(page.getByTestId('rd-outdated-journey')).toHaveCount(0);
  expect(await readiness(page, 'outdated')).toBe(0);
  await closeDoc(page);

  // A step is renamed through the Assistant: what the journey cards are made from changes.
  await page.locator('.djs-element[data-element-id="send"]').first().click();
  const before = await chatLength(page);
  const composer = page.locator('.assistant-composer textarea');
  await composer.fill('rename this to Verify Request');
  await composer.press('Enter');
  await waitAssistant(page, before);
  await expect(
    page.locator('.djs-element[data-element-id="send"]').first().locator('text').first()
  ).toContainText('Verify Request');

  await openDoc(page);
  await expect(page.getByTestId('rd-template-srs')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('rd-outdated-journey')).toBeVisible();
  expect(await readiness(page, 'outdated')).toBe(1);
  await expect(
    section(page, 'journey').getByText('The system does what the diagram says.')
  ).toBeVisible();

  await page.getByTestId('rd-keep-journey').click();
  await expect(page.getByTestId('rd-outdated-journey')).toHaveCount(0);
  await expect(page.getByTestId('rd-edited-journey')).toBeVisible();
  expect(await readiness(page, 'outdated')).toBe(0);
});

test('the Markdown download carries the sections, the tables, and the switches and edits', async ({
  page,
}) => {
  await openLeaveRequest(page);
  await applyForms(page);
  await openDoc(page);
  await page.getByTestId('rd-template-srs').click();
  await page.getByTestId('rd-toggle-nfr').uncheck();
  await page.getByTestId('rd-edit-overall').click();
  await page.getByTestId('rd-editor-overall').fill('Written by the presales team.');
  await page.getByTestId('rd-save-overall').click();

  // Screens from the forms are tables on the page and in the file.
  const card = section(page, 'journey').locator('.rd-step', {
    has: page.getByRole('columnheader', { name: 'Field' }),
  });
  await expect(card.first()).toBeVisible();
  await expect(card.first().getByText('user task')).toBeVisible();

  const md = await downloadText(page, 'rd-markdown');
  expect(md.name).toMatch(/-srs\.md$/);
  expect(md.text.startsWith('# Leave request: software requirements specification\n')).toBe(true);
  expect(md.text).toContain('## 1. Document information');
  expect(md.text).toContain('Written by the presales team.');
  expect(md.text).not.toContain('Non-functional requirements');
  expect(md.text).toMatch(/\| Field \| Type \| Required \| Validation \| Shown when \| Notes \|/);
  expect(md.text).toMatch(/\| Requirement \| Element \| Type \| Lane \| Element id \|/);
  // Element ids are code spans, not escaped text.
  expect(md.text).toMatch(/\| `[A-Za-z0-9_]+` \|/);
  expect(md.text).not.toMatch(/\\_/);
  expect(md.text).toContain('**FR-01**');
  expect(md.text).toMatch(/### \d+\. .+\n\n- \*\*Type:\*\* user task/);
  expect(md.text).toContain('[?]');
});

test('the Word download is a real .docx with the title, the sections, a table and the diagram picture', async ({
  page,
}) => {
  await openLeaveRequest(page);
  await applyForms(page);
  await openDoc(page);
  await page.getByTestId('rd-template-srs').click();
  await page.getByTestId('rd-field-client').fill('Acme Corp');
  await page.getByTestId('rd-field-client').press('Enter');

  const pending = page.waitForEvent('download');
  await page.getByTestId('rd-docx').click();
  const file = await pending;
  expect(file.suggestedFilename()).toMatch(/-srs\.docx$/);
  const bytes = await readFile((await file.path()) as string);
  expect([...bytes.subarray(0, 2)]).toEqual([0x50, 0x4b]);

  const files = unzipSync(new Uint8Array(bytes));
  expect(Object.keys(files)).toContain('word/document.xml');
  const xml = strFromU8(files['word/document.xml']);
  const text = [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(' ');
  expect(text).toContain('Leave request: software requirements specification');
  expect(text).not.toContain('specification: software');
  expect(text).not.toContain('Nothing is modelled');
  expect(text).toContain('Acme Corp');
  expect(text).toContain('Process journey');
  expect(text).toMatch(/Type:\s+user task/);
  expect(text).toContain('Traceability matrix');
  expect(xml).toContain('<w:tbl>');
  // The diagram is a PNG in the file, rendered from the canvas.
  const media = Object.entries(files).filter(([name]) => name.startsWith('word/media/'));
  expect(media.length).toBe(1);
  expect([...media[0][1].subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  expect(xml).toContain('<w:drawing>');
});

test('step notes and NFR targets are typed in the workspace, stored with the document and kept after a reload', async ({
  page,
}) => {
  await openLeaveRequest(page);
  await openDoc(page);
  await page.getByTestId('rd-template-srs').click();

  const stored = () =>
    page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('bpmn-studio.reqdoc.v1'));
      return key ? JSON.parse(localStorage.getItem(key) as string) : {};
    });

  const target = page.getByTestId('rd-nfr-value').first();
  await target.fill('95th percentile under 2 s');
  await target.blur();
  await expect.poll(async () => Object.values((await stored()).nfrValues ?? {})).toEqual(['95th percentile under 2 s']);

  const fold = page.locator('[data-testid^="rd-note-"]:not(input)').first();
  await fold.locator('summary').click();
  const field = fold.locator('input').first();
  await field.fill('Reads the leave balance');
  await field.blur();
  await expect(fold.getByText('1 filled')).toBeVisible();
  await expect.poll(async () => Object.keys((await stored()).notes ?? {}).length).toBe(1);

  await closeDoc(page);
  await reloadKeepingDiagram(page);
  await openDoc(page);
  await page.getByTestId('rd-template-srs').click();
  await expect(page.getByTestId('rd-nfr-value').first()).toHaveValue('95th percentile under 2 s');
});

test('the spec pack is a zip with the steps, the process, the forms and the scenarios', async ({
  page,
}) => {
  await openLeaveRequest(page);
  await applyForms(page);
  await openDoc(page);
  await expect(page.getByTestId('rd-specpack')).toBeDisabled();
  await page.getByTestId('rd-template-srs').click();

  const pending = page.waitForEvent('download');
  await page.getByTestId('rd-specpack').click();
  const file = await pending;
  expect(file.suggestedFilename()).toMatch(/-spec\.zip$/);
  const files = unzipSync(new Uint8Array(await readFile((await file.path()) as string)));
  const names = Object.keys(files);
  for (const fixed of ['README.md', 'AGENTS.snippet.md', 'spec.json', 'process.bpmn', 'open-questions.md'])
    expect(names).toContain(fixed);
  expect(names.some((n) => /^acceptance\/.+\.feature$/.test(n))).toBe(true);
  expect(names.some((n) => /^forms\/.+\.form$/.test(n))).toBe(true);
  const steps = names.filter((n) => /^steps\/\d{2,}-.+\.md$/.test(n));
  expect(steps.length).toBeGreaterThan(3);
  const userTask = steps.find((n) => strFromU8(files[n]).includes('type: "user task"'));
  expect(userTask).toBeTruthy();
  expect(strFromU8(files[userTask as string])).toMatch(/^---\nelement: ".+"\n/);
  expect(JSON.parse(strFromU8(files['spec.json'])).schemaVersion).toBe(1);
  expect(strFromU8(files['process.bpmn'])).toContain('<bpmn:definitions');
});

test('print shows only the document, and no part of the app', async ({ page }) => {
  await openLeaveRequest(page);
  await openDoc(page);
  await page.getByTestId('rd-template-srs').click();
  await expect(page.getByTestId('rd-print-root')).toBeHidden();

  await page.emulateMedia({ media: 'print' });
  const printed = page.locator('#reqdoc-print');
  await expect(printed).toBeVisible();
  await expect(workspace(page)).toBeHidden();
  await expect(page.getByTestId('app-header')).toBeHidden();
  await expect(printed.getByRole('heading', { level: 1 })).toHaveText(
    'Leave request: software requirements specification'
  );
  await expect(printed.locator('section.rd-section').first()).toBeVisible();
  // No edit controls in the copy that prints.
  await expect(printed.locator('button, textarea, input')).toHaveCount(0);
  const shown = await page.evaluate(() =>
    [...document.body.children]
      .filter((el) => getComputedStyle(el).display !== 'none')
      .map((el) => el.id || el.tagName.toLowerCase())
  );
  expect(shown).toEqual(['reqdoc-print']);

  // The browser can render it to PDF: the cover page and at least one more.
  const pdf = await page.pdf({ format: 'A4' });
  expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  expect((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length).toBeGreaterThan(1);

  await page.emulateMedia({ media: 'screen' });
  await expect(printed).toBeHidden();
  await expect(workspace(page)).toBeVisible();
});

test('Write with AI proposes a draft per section, Apply stores it, and a reload keeps it', async ({
  page,
}) => {
  await openLeaveRequest(page);
  await openDoc(page);
  const confirmBefore = await readiness(page, 'confirm');

  await page.getByTestId('rd-ai').click();
  await expect(page.getByTestId('rd-draft-goals')).toBeVisible({ timeout: 20_000 });
  for (const id of ['summary', 'goals', 'scope', 'metrics', 'assumptions'])
    await expect(page.getByTestId(`rd-draft-${id}`)).toBeVisible();
  // A draft is not in the document: the counts and the stored record are as they were.
  expect(await readiness(page, 'confirm')).toBe(confirmBefore);
  expect(await storedAi(page)).toEqual([]);
  await expect(page.getByTestId('rd-ai-drafts')).toContainText('5');
  await page.getByTestId('rd-draft-goals').scrollIntoViewIfNeeded();
  await aiShot(page, 'ai-draft.png');

  await page.getByTestId('rd-apply-goals').click();
  await expect(page.getByTestId('rd-draft-goals')).toHaveCount(0);
  const goals = section(page, 'goals');
  await expect(goals.getByText('The goal of this process is to handle each request')).toBeVisible();
  await expect(goals.locator('.rd-aimark')).toHaveCount(1);
  await expect(page.getByTestId('rd-ai-goals')).toBeVisible();
  expect(await storedAi(page)).toEqual(['goals']);
  await aiShot(page, 'ai-applied.png');

  await page.getByTestId('rd-apply-all').click();
  await expect(page.getByTestId('rd-ai-drafts')).toHaveCount(0);
  expect((await storedAi(page)).sort()).toEqual(
    ['assumptions', 'goals', 'metrics', 'scope', 'summary'].sort()
  );
  expect(await readiness(page, 'outdated')).toBe(0);

  const md = await downloadText(page, 'rd-markdown');
  expect(md.text).toContain('The goal of this process is to handle each request');

  await closeDoc(page);
  await reloadKeepingDiagram(page);
  await openDoc(page);
  await expect(
    section(page, 'goals').getByText('The goal of this process is to handle each request')
  ).toBeVisible();
  await expect(section(page, 'goals').locator('.rd-aimark')).toHaveCount(1);
  await expect(page.getByTestId('rd-ai-goals')).toBeVisible();
  expect(await readiness(page, 'outdated')).toBe(0);

  // Regenerate one section: a new draft for it alone, the applied text stays until it is applied.
  await page.getByTestId('rd-regen-goals').click();
  await expect(page.getByTestId('rd-draft-goals')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('rd-draft-summary')).toHaveCount(0);
  await page.getByTestId('rd-discard-goals').click();
  await expect(page.getByTestId('rd-draft-goals')).toHaveCount(0);
  await expect(page.getByTestId('rd-ai-goals')).toBeVisible();
});

test('a number the model made up shows [?] and to confirm, and an applied AI text goes Outdated with the diagram', async ({
  page,
}) => {
  await openApp(page);
  await importAs(page, 'mock-reqdoc-numbers.bpmn');
  await openDoc(page);

  await page.getByTestId('rd-ai').click();
  const draft = page.getByTestId('rd-draft-summary');
  await expect(draft).toBeVisible({ timeout: 20_000 });
  await expect(draft.getByText(/within \[\?\] hours at a cost of USD \[\?\]/)).toBeVisible();
  await expect(draft.locator('li[data-confirm]').last()).toBeVisible();
  await expect(draft.getByText('37')).toHaveCount(0);
  await page.getByTestId('rd-apply-all').click();
  expect(await readiness(page, 'outdated')).toBe(0);
  await closeDoc(page);

  // The diagram changes: the AI text was written for another state.
  await page.locator('.djs-element[data-element-id="send"]').first().click();
  const before = await chatLength(page);
  const composer = page.locator('.assistant-composer textarea');
  await composer.fill('rename this to Verify Request');
  await composer.press('Enter');
  await waitAssistant(page, before);

  await openDoc(page);
  await expect(page.getByTestId('rd-outdated-summary')).toBeVisible();
  expect(await readiness(page, 'outdated')).toBeGreaterThan(0);
  await page.getByTestId('rd-keep-summary').click();
  await expect(page.getByTestId('rd-outdated-summary')).toHaveCount(0);
  await expect(page.getByTestId('rd-ai-summary')).toBeVisible();
  await page.getByTestId('rd-ai-remove-summary').click();
  await expect(page.getByTestId('rd-ai-summary')).toHaveCount(0);
});

test('Discard leaves the document and the stored record unchanged', async ({ page }) => {
  await openLeaveRequest(page);
  await openDoc(page);
  const before = await paper(page).innerText();

  await page.getByTestId('rd-ai').click();
  await expect(page.getByTestId('rd-draft-goals')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('rd-discard-goals').click();
  await expect(page.getByTestId('rd-draft-goals')).toHaveCount(0);
  await page.getByTestId('rd-discard-all').click();
  await expect(page.getByTestId('rd-ai-drafts')).toHaveCount(0);
  await expect(page.locator('[data-testid^="rd-draft-"]')).toHaveCount(0);
  expect(await paper(page).innerText()).toBe(before);
  expect(await storedAi(page)).toEqual([]);

  // Switching the language drops a draft too: it was written for the other language.
  await page.getByTestId('rd-ai').click();
  await expect(page.getByTestId('rd-draft-goals')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('rd-lang-id').click();
  await expect(page.locator('[data-testid^="rd-draft-"]')).toHaveCount(0);
});

test('Done while the model is writing stops the call and keeps nothing', async ({ page }) => {
  await openApp(page);
  await importAs(page, 'mock-reqdoc-slow.bpmn');
  await openDoc(page);

  await page.getByTestId('rd-ai').click();
  await expect(page.getByTestId('rd-ai-progress')).toBeVisible();
  await expect(page.getByTestId('rd-ai-progress')).toContainText('characters');
  await expect(page.getByTestId('rd-ai')).toBeDisabled();
  await closeDoc(page);

  // The slow reply would have finished by now; nothing of it arrives.
  await page.waitForTimeout(3500);
  await openDoc(page);
  await expect(page.getByTestId('rd-ai-progress')).toHaveCount(0);
  await expect(page.locator('[data-testid^="rd-draft-"]')).toHaveCount(0);
  await expect(page.getByTestId('rd-ai')).toBeEnabled();
  expect(await storedAi(page)).toEqual([]);

  // Stop does the same without leaving.
  await page.getByTestId('rd-ai').click();
  await expect(page.getByTestId('rd-ai-progress')).toBeVisible();
  await page.getByTestId('rd-ai-stop').click();
  await expect(page.getByTestId('rd-ai-progress')).toHaveCount(0);
  await page.waitForTimeout(3000);
  await expect(page.locator('[data-testid^="rd-draft-"]')).toHaveCount(0);
});

test('a provider error shows the app message and keeps the document as it is', async ({ page }) => {
  await openApp(page);
  await importAs(page, 'mock-error-401.bpmn');
  await openDoc(page);
  await page.getByTestId('rd-ai').click();
  await expect(page.getByTestId('rd-ai-error')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('rd-ai-error')).toContainText(/key|authenticat/i);
  await expect(page.locator('[data-testid^="rd-draft-"]')).toHaveCount(0);
  await expect(page.getByTestId('rd-ai')).toBeEnabled();
});

test('without an API key, Write with AI points to Settings and the document still works', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({
        state: {
          provider: 'deepseek',
          apiKey: '',
          isConfigured: false,
          hasAcknowledgedPrivacy: true,
          propertiesPanelCollapsed: true,
          availableModels: [],
          routerBaseUrl: '',
          routerModels: [],
        },
        version: 0,
      })
    );
    localStorage.removeItem('bpmn-studio.richGraph.v2');
    localStorage.removeItem('bpmn-studio.chat.v1');
  });
  await page.goto('/');
  await page.getByRole('dialog').getByRole('button', { name: 'Try a sample first' }).click();
  await expect(page.locator('.djs-element').first()).toBeVisible({ timeout: 15_000 });
  await openDoc(page);

  await page.getByTestId('rd-ai').click();
  await expect(page.getByTestId('rd-ai-needs-key')).toContainText('Settings');
  await expect(page.locator('[data-testid^="rd-draft-"]')).toHaveCount(0);
  await expect(section(page, 'summary')).toBeVisible();
  expect(await readiness(page, 'confirm')).toBeGreaterThan(0);
  const md = await downloadText(page, 'rd-markdown');
  expect(md.text).toContain('## 1. Document information');
});

test('hand edits on the canvas reach the document when it opens, and the canvas toasts stay off the page', async ({
  page,
}) => {
  await openApp(page);
  await importCoverage(page);
  // The import toast is on screen before the workspace opens.
  await expect(page.getByTestId('notice-stack')).toBeVisible();

  const manual = page.locator('.djs-element[data-element-id="manual"]').first();
  await manual.dblclick();
  await expect(page.locator('.djs-direct-editing-parent')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('Hand typed step');
  await page
    .locator('.djs-container svg')
    .first()
    .click({ position: { x: 5, y: 5 } });
  await expect(manual).toContainText('Hand typed step');

  await openDoc(page);
  await expect(section(page, 'flow').getByText('Hand typed step').first()).toBeVisible();
  await expect(page.getByTestId('notice-stack')).toBeHidden();

  // The readiness pill is above the page, not on it.
  await page.getByTestId('rd-paper-wrap').hover();
  await page.mouse.wheel(0, 600);
  const pill = await page.getByTestId('rd-readiness').boundingBox();
  const scroller = await page.locator('.rd-scroll').boundingBox();
  expect(pill && scroller && pill.y + pill.height <= scroller.y + 1).toBe(true);
});

test('screenshots of the workspace', async ({ page }) => {
  test.skip(!SHOT_DIR, 'set REQDOC_SHOT_DIR to write them');
  fs.mkdirSync(SHOT_DIR as string, { recursive: true });
  await openLeaveRequest(page);
  await applyForms(page);
  await openDoc(page);
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    for (const template of ['prd', 'srs'] as const) {
      await page.getByTestId(`rd-template-${template}`).click();
      await expect(page.getByTestId(`rd-template-${template}`)).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SHOT_DIR as string, `${template}-${width}.png`) });
    }
  }
  await page.getByTestId('rd-template-srs').click();
  await page.getByTestId('rd-edit-overall').click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOT_DIR as string, `srs-editing-1024.png`) });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByTestId('rd-save-overall').click();
  await section(page, 'interfaces').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOT_DIR as string, `srs-tables-1440.png`) });
  const docx = page.waitForEvent('download');
  await page.getByTestId('rd-docx').click();
  await (await docx).saveAs(path.join(SHOT_DIR as string, 'srs.docx'));
  await page.emulateMedia({ media: 'print' });
  await page.pdf({ path: path.join(SHOT_DIR as string, 'srs-print.pdf'), format: 'A4' });
  // The print layout as a picture: the printed page is A4 wide, so the viewport is too.
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.screenshot({ path: path.join(SHOT_DIR as string, 'srs-print-top.png') });
  await page
    .locator('#reqdoc-print section.rd-section[data-section], #reqdoc-print section.rd-section')
    .nth(3)
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: path.join(SHOT_DIR as string, 'srs-print-body.png'),
    fullPage: true,
  });
});

test('Reset diagram clears the requirements document, so a new diagram starts with an empty cover', async ({
  page,
}) => {
  await openLeaveRequest(page);
  await openDoc(page);
  await page.getByTestId('rd-field-client').fill('Acme Corp');
  await page.getByTestId('rd-field-client').press('Enter');
  await closeDoc(page);

  await resetDiagram(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.getByRole('button', { name: /^Leave request/ }).click();
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]')).toBeVisible({
    timeout: 15_000,
  });
  await openDoc(page);
  await expect(page.getByTestId('rd-field-client')).toHaveValue('');
});
