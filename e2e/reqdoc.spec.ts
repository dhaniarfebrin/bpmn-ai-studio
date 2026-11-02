import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { expect, test, type Page } from '@playwright/test';
import { chatLength, importCoverage, openApp, waitAssistant } from './helpers';

// The requirements document (PRD / SRS), the parts that need no model: opening it from the Export menu, the template and
// language switches, section switches, edits that survive a reload and go Outdated when the diagram changes, the three
// downloads, and print. The leave request template is the diagram; its forms come from the mock model.
// Run with `E2E_PORT=5310 MOCK_LLM_PORT=4510 bunx playwright test e2e/reqdoc.spec.ts --output=/tmp/pw-reqdoc`.
// Set REQDOC_SHOT_DIR to write the screenshots of the workspace at 1440 and 1024.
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

  await page.getByTestId('rd-edit-functional').click();
  await page.getByTestId('rd-editor-functional').fill('The system does what the diagram says.');
  await page.getByTestId('rd-save-functional').click();
  await expect(page.getByTestId('rd-edited-functional')).toBeVisible();
  await expect(page.getByTestId('rd-outdated-functional')).toHaveCount(0);
  expect(await readiness(page, 'outdated')).toBe(0);
  await closeDoc(page);

  // A step is renamed through the Assistant: what the functional requirements are made from changes.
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
  await expect(page.getByTestId('rd-outdated-functional')).toBeVisible();
  expect(await readiness(page, 'outdated')).toBe(1);
  await expect(
    section(page, 'functional').getByText('The system does what the diagram says.')
  ).toBeVisible();

  await page.getByTestId('rd-keep-functional').click();
  await expect(page.getByTestId('rd-outdated-functional')).toHaveCount(0);
  await expect(page.getByTestId('rd-edited-functional')).toBeVisible();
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
  await expect(
    section(page, 'interfaces').getByRole('columnheader', { name: 'Field' }).first()
  ).toBeVisible();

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
  expect(text).toContain('Functional requirements');
  expect(text).toContain('Traceability matrix');
  expect(xml).toContain('<w:tbl>');
  // The diagram is a PNG in the file, rendered from the canvas.
  const media = Object.entries(files).filter(([name]) => name.startsWith('word/media/'));
  expect(media.length).toBe(1);
  expect([...media[0][1].subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  expect(xml).toContain('<w:drawing>');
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
