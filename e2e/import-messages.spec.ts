import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';

const c8 = (name: string) => path.resolve(`src/lib/fixtures/camunda/c8/${name}.bpmn`);
const c7 = (name: string) => path.resolve(`src/lib/fixtures/camunda/c7/${name}.bpmn`);

// The yellow strip on the canvas, one line per message.
const banner = (page: Page) => page.getByTestId('import-banner');
const bannerLines = (page: Page) => banner(page).locator('div.truncate').allInnerTexts();
// The warning above the prompt, where a failed import says why.
const failure = (page: Page) => page.locator('p.text-amber-800');

// Texts the user must never meet: the validator's own words and ids made by an editor.
const TECHNICAL = /Semantic validation failed|without linkName|Process_[\w]+|Gateway_[\w]+|EventSubProcess_1|skipped:|not preserved/;

const blockedFiles = [
  { file: 'properties-provider', says: /"LinkEvent_1" off-page link has no link name/ },
  { file: 'message-subscription', says: /An unnamed event sub-process needs exactly one start event, found 2/ },
  { file: 'execution-listeners', says: /An unnamed gateway has no incoming flow/ },
];

for (const { file, says } of blockedFiles) {
  test(`a Camunda 8 file the checks refuse (${file}) fails in plain words and leaves no stale banner`, async ({ page }) => {
    await openApp(page);
    await page.setInputFiles('input[type=file]', c8(file));

    await expect(failure(page)).toContainText(`${file}.bpmn was not imported`);
    await expect(failure(page)).toContainText(says);
    await expect(failure(page)).toContainText('Fix this in the tool that made the file');
    await expect(failure(page)).not.toContainText(TECHNICAL);
    // The strip of the failed file is gone, so nothing there speaks about a diagram that is not shown.
    await expect(banner(page)).toHaveCount(0);
  });
}

test('the same refusal reads in Indonesian, with the file named', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Open settings' }).click();
  await page.getByRole('tab', { name: 'General' }).click();
  await page.getByLabel('Language / Bahasa').selectOption('id');
  await page.keyboard.press('Escape');
  await page.setInputFiles('input[type=file]', c8('properties-provider'));

  await expect(failure(page)).toContainText('properties-provider.bpmn tidak diimpor');
  await expect(failure(page)).toContainText('Link antar-halaman "LinkEvent_1" belum punya nama link');
  await expect(failure(page)).toContainText('Perbaiki di aplikasi tempat file ini dibuat');
  await expect(failure(page)).not.toContainText(TECHNICAL);
  await expect(banner(page)).toHaveCount(0);
});

test('warnings of a file that imports talk about the diagram, not about ids', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', c8('error-root-element'));
  await expect(page.locator('.djs-element').first()).toBeVisible();

  await expect(banner(page)).toContainText('The diagram has no start event');
  const text = (await bannerLines(page)).join('\n');
  expect(text).not.toMatch(TECHNICAL);
});

test('a connection removed twice for the same reason shows once, with its count', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', c7('loan-granting'));
  await expect(page.locator('.djs-element').first()).toBeVisible();

  await expect(banner(page)).toBeVisible();
  const lines = await bannerLines(page);
  expect(new Set(lines).size).toBe(lines.length);
  expect(lines.some((line) => /sub-process boundary.* \(×2\)$/.test(line))).toBe(true);
});

test('the layout fallback warning is a clear sentence', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', c7('handwritten-events-listeners-data'));
  await expect(page.locator('.djs-element').first()).toBeVisible();

  const lines = await bannerLines(page);
  expect(lines.join('\n')).not.toContain('Automatic layout failed');
  expect(lines.some((line) => /could not be arranged automatically, so a simple layout is shown/.test(line))).toBe(true);
});

test('importing a file with links to other files names the loss in plain words', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', path.resolve('e2e/fixtures/camunda/camunda-7-import-not-kept.bpmn'));
  await expect(page.locator('.djs-element').first()).toBeVisible();

  const shown = [...(await bannerLines(page)), await page.locator('[data-testid="engine-lossy-warning"]').innerText().catch(() => '')].join('\n');
  expect(shown).toContain('links to other files');
  expect(shown).not.toMatch(/bpmn:Definitions|not preserved/);
});

