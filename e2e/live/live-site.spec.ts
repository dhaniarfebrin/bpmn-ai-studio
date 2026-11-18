import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';

// Live E2E against the deployed site with the real DeepSeek provider.
// The key comes only from env LIVE_E2E_KEY; it is never written to a file.
const KEY = process.env.LIVE_E2E_KEY || '';
const OUT = process.env.LIVE_E2E_OUT || path.join(os.tmpdir(), 'bpmn-live-e2e');
const GEN_TIMEOUT = 120_000;
const promptBox = 'textarea[placeholder^="Describe"]';

type Rect = { x: number; y: number; w: number; h: number };
type Layout = {
  shapes: Record<string, Rect & { type: string; name: string; parent: string }>;
  messageFlows: { id: string; source: string; target: string }[];
  counts: Record<string, number>;
};

const consoleErrors: string[] = [];
const failedRequests: string[] = [];
let ctx: BrowserContext;
let page: Page;

function watch(p: Page) {
  p.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300));
  });
  p.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message.slice(0, 300)}`));
  p.on('requestfailed', (r) => failedRequests.push(`${r.url()} ${r.failure()?.errorText}`));
  p.on('response', (r) => {
    if (r.status() >= 400) failedRequests.push(`${r.status()} ${r.url()}`);
  });
}

const shot = (p: Page, name: string) => p.screenshot({ path: path.join(OUT, `${name}.png`) });
const chatLen = (p: Page) =>
  p.evaluate(() => JSON.parse(localStorage.getItem('bpmn-studio.chat.v1') || '[]').length);
const lastReply = (p: Page) =>
  p.evaluate(() => {
    const chat = JSON.parse(localStorage.getItem('bpmn-studio.chat.v1') || '[]');
    return (chat[chat.length - 1]?.display ?? '') as string;
  });

async function prompt(p: Page, text: string) {
  const before = await chatLen(p);
  const box = p.locator(promptBox);
  await box.fill(text);
  await box.press('Enter');
  await p.waitForFunction(
    (n) => {
      const chat = JSON.parse(localStorage.getItem('bpmn-studio.chat.v1') || '[]');
      return chat.length > n && chat[chat.length - 1]?.role === 'assistant';
    },
    before,
    { timeout: GEN_TIMEOUT },
  );
  await p.waitForTimeout(1500); // let the canvas apply
}

// Drop every stored diagram, draft and chat (the key and settings live under another prefix), then reload.
async function freshDiagram(p: Page) {
  await p.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('bpmn-studio.')) localStorage.removeItem(k);
  });
  await p.reload();
}

// Export is a menu: open it, then pick the item.
async function pickExport(p: Page, item: 'Export BPMN' | 'Export SVG' | 'Export PNG') {
  await p.getByRole('button', { name: 'Export', exact: true }).click();
  await p.getByRole('menuitem', { name: item }).click();
}

async function exportXml(p: Page, save?: string) {
  const [dl] = await Promise.all([p.waitForEvent('download'), pickExport(p, 'Export BPMN')]);
  const file = await dl.path();
  const xml = fs.readFileSync(file, 'utf8');
  if (save) fs.writeFileSync(path.join(OUT, save), xml);
  return xml;
}

// Parse DI bounds + element metadata out of exported BPMN XML (in-browser DOMParser).
async function layoutOf(p: Page, xml: string): Promise<Layout> {
  return p.evaluate((src) => {
    const doc = new DOMParser().parseFromString(src, 'text/xml');
    const byId: Record<string, Element> = {};
    doc.querySelectorAll('[id]').forEach((e) => (byId[e.getAttribute('id')!] = e));
    const parentOf: Record<string, string> = {};
    const shapes: Layout['shapes'] = {};
    for (const s of Array.from(doc.getElementsByTagNameNS('*', 'BPMNShape'))) {
      const id = s.getAttribute('bpmnElement')!;
      const b = s.getElementsByTagNameNS('*', 'Bounds')[0];
      const el = byId[id];
      if (!b || !el) continue;
      let parent = '';
      const proc = el.closest('process');
      if (proc) {
        const part = Array.from(doc.getElementsByTagNameNS('*', 'participant')).find(
          (q) => q.getAttribute('processRef') === proc.getAttribute('id'),
        );
        parent = part?.getAttribute('id') || proc.getAttribute('id') || '';
      }
      parentOf[id] = parent;
      shapes[id] = {
        x: +b.getAttribute('x')!,
        y: +b.getAttribute('y')!,
        w: +b.getAttribute('width')!,
        h: +b.getAttribute('height')!,
        type: el.localName,
        name: el.getAttribute('name') || '',
        parent,
      };
    }
    const messageFlows = Array.from(doc.getElementsByTagNameNS('*', 'messageFlow')).map((m) => ({
      id: m.getAttribute('id')!,
      source: m.getAttribute('sourceRef')!,
      target: m.getAttribute('targetRef')!,
    }));
    const counts: Record<string, number> = {};
    for (const s of Object.values(shapes)) counts[s.type] = (counts[s.type] || 0) + 1;
    return { shapes, messageFlows, counts };
  }, xml);
}

const FLOW_NODES = (l: Layout) =>
  Object.entries(l.shapes).filter(
    ([, s]) => !['participant', 'lane', 'textAnnotation', 'boundaryEvent'].includes(s.type),
  );

function overlaps(l: Layout) {
  const nodes = FLOW_NODES(l);
  const bad: string[] = [];
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) {
      const [ia, a] = nodes[i];
      const [ib, b] = nodes[j];
      if (a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1)
        bad.push(`${ia}<>${ib}`);
    }
  return bad;
}

// Start events must not sit right of any other flow node in their scope; ends are the rightmost.
function startLeftEndRight(l: Layout, scope?: string) {
  const nodes = FLOW_NODES(l).filter(([, s]) => scope === undefined || s.parent === scope);
  const starts = nodes.filter(([, s]) => s.type === 'startEvent');
  const ends = nodes.filter(([, s]) => s.type === 'endEvent');
  const others = nodes.filter(([, s]) => s.type !== 'startEvent' && s.type !== 'endEvent');
  const minOther = Math.min(...others.map(([, s]) => s.x));
  const maxOther = Math.max(...others.map(([, s]) => s.x + s.w));
  return {
    starts: starts.length,
    ends: ends.length,
    startOk: starts.every(([, s]) => s.x + s.w <= minOther + 1),
    // Branches may end early (a reject path); require the rightmost node overall to be an end event
    // and every end to sit right of every start.
    endOk:
      ends.length > 0 &&
      Math.max(...ends.map(([, s]) => s.x + s.w)) >= maxOther - 1 &&
      ends.every(([, e]) => starts.every(([, st]) => e.x > st.x)),
  };
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  expect(KEY, 'set LIVE_E2E_KEY').not.toBe('');
  fs.mkdirSync(OUT, { recursive: true });
  ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 900 } });
  page = await ctx.newPage();
  watch(page);
});

test.afterAll(async () => {
  console.log('CONSOLE_ERRORS', JSON.stringify(consoleErrors.map((e) => e.replaceAll(KEY, '***')), null, 1));
  console.log('FAILED_REQUESTS', JSON.stringify(failedRequests, null, 1));
  await ctx?.close();
});

test('S1 site opens: 200, assets load, no fatal console error', async () => {
  const res = await page.goto('/');
  expect(res?.status()).toBe(200);
  await expect(page.getByRole('dialog')).toContainText('Before you start');
  const assets = await page.evaluate(() =>
    performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /\.(js|css)(\?|$)/.test(n)),
  );
  expect(assets.some((a) => a.endsWith('.js'))).toBe(true);
  expect(assets.some((a) => a.endsWith('.css'))).toBe(true);
  const html = await (await page.request.get('/')).text();
  console.log('S1 version in html/ui:', /0\.3\.\d/.exec(html)?.[0] ?? '(not in html)', '| body has v0.3:', /v?0\.3\.\d/.test(await page.locator('body').innerText()));
  await shot(page, 's1-open');
  expect(consoleErrors.filter((e) => !/favicon/i.test(e))).toEqual([]);
});

test('S2 onboarding: DeepSeek key via Settings persists across reload', async () => {
  await page.getByRole('button', { name: 'I understand' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Connect your AI');
  await dialog.getByRole('button', { name: /^(Change|Ubah)$/ }).click();
  await dialog.locator('#provider').selectOption('deepseek');
  await dialog.locator('#api-key').fill(KEY);
  await dialog.getByRole('button', { name: 'Connect' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  const state = () =>
    page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('bpmn-ai-storage') || '{}').state || {};
      return { provider: s.provider, hasKey: !!s.apiKey, isConfigured: s.isConfigured, models: (s.availableModels || []).length, selected: s.selectedModel ?? s.model };
    });
  console.log('S2 state after save:', JSON.stringify(await state()));
  await page.reload();
  await expect(page.locator(promptBox)).toBeVisible();
  const after = await state();
  console.log('S2 state after reload:', JSON.stringify(after));
  expect(after.provider).toBe('deepseek');
  expect(after.hasKey).toBe(true);
  const options = await page.locator('#model-float option').allTextContents();
  console.log('S2 model options:', JSON.stringify(options));
  expect(options.length).toBeGreaterThan(0);
  await shot(page, 's2-configured');
});

test('S3 generate leave-approval process from prompt', async () => {
  await prompt(
    page,
    "Create a simple leave approval process: start, task 'Submit leave request', task 'Manager review', exclusive gateway 'Approved?'. If yes, task 'Notify employee' then end 'Leave granted'. If no, end 'Leave rejected'.",
  );
  console.log('S3 reply:', (await lastReply(page)).slice(0, 200));
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const l = await layoutOf(page, await exportXml(page, 's3.bpmn'));
  console.log('S3 counts:', JSON.stringify(l.counts));
  expect(l.counts.startEvent).toBeGreaterThanOrEqual(1);
  expect(l.counts.exclusiveGateway).toBeGreaterThanOrEqual(1);
  expect(overlaps(l)).toEqual([]);
  const slr = startLeftEndRight(l);
  console.log('S3 start/end:', JSON.stringify(slr));
  expect(slr.startOk).toBe(true);
  expect(slr.endOk).toBe(true);
  await shot(page, 's3-generated');
});

let beforeEdit: Layout;
test('S4 prompt edit is precise and Undo AI change restores', async () => {
  beforeEdit = await layoutOf(page, await exportXml(page));
  await prompt(page, "Add a task named 'Update HR system' right after 'Notify employee'.");
  console.log('S4 reply:', (await lastReply(page)).slice(0, 200));
  const dlg = page.getByRole('dialog');
  if (await dlg.count()) {
    console.log('S4 unexpected dialog:', (await dlg.innerText()).slice(0, 200));
    await shot(page, 's4-dialog');
  }
  const after = await layoutOf(page, await exportXml(page, 's4.bpmn'));
  const newIds = Object.keys(after.shapes).filter((id) => !(id in beforeEdit.shapes));
  const added = newIds.filter((id) => /update hr/i.test(after.shapes[id].name));
  console.log('S4 new ids:', JSON.stringify(newIds.map((i) => after.shapes[i].name || i)));
  expect(added).toHaveLength(1);
  expect(newIds.length).toBe(1);
  const gone = Object.keys(beforeEdit.shapes).filter((id) => !(id in after.shapes));
  expect(gone).toEqual([]);
  const target = Object.values(after.shapes).find((s) => /notify employee/i.test(s.name))!;
  const shifts = Object.entries(beforeEdit.shapes).map(([id, b]) => ({
    id,
    name: b.name,
    dx: after.shapes[id].x - b.x,
    dy: after.shapes[id].y - b.y,
    upstream: b.x < target.x - 1,
  }));
  console.log('S4 shifts:', JSON.stringify(shifts.map((s) => `${s.name || s.id}:${Math.round(s.dx)},${Math.round(s.dy)}`)));
  // Elements upstream of the insertion point should barely move.
  expect(shifts.filter((s) => s.upstream && (Math.abs(s.dx) > 60 || Math.abs(s.dy) > 60))).toEqual([]);
  expect(overlaps(after)).toEqual([]);
  await shot(page, 's4-edited');

  await page.getByRole('button', { name: /^Undo last AI change/ }).click();
  const restore = page.getByRole('dialog');
  if (await restore.count()) await restore.getByRole('button', { name: 'Restore diagram' }).click();
  await page.waitForTimeout(1500);
  const undone = await layoutOf(page, await exportXml(page));
  expect(Object.keys(undone.shapes).sort()).toEqual(Object.keys(beforeEdit.shapes).sort());
  for (const [id, b] of Object.entries(beforeEdit.shapes)) {
    expect(Math.abs(undone.shapes[id].x - b.x), `x ${id}`).toBeLessThanOrEqual(2);
    expect(Math.abs(undone.shapes[id].y - b.y), `y ${id}`).toBeLessThanOrEqual(2);
  }
  await shot(page, 's4-undone');
});

test('S5 two pools with message flow: stretched, start left', async () => {
  // Fresh diagram state so the previous process does not interfere.
  await freshDiagram(page);
  await expect(page.locator(promptBox)).toBeVisible();
  await prompt(
    page,
    "Create a collaboration with two pools. Pool 'Customer': start, task 'Place order', task 'Receive goods', end. Pool 'Shop': start, task 'Confirm order', task 'Ship goods', end. Message flows: 'Place order' to 'Confirm order', and 'Ship goods' to 'Receive goods'.",
  );
  console.log('S5 reply:', (await lastReply(page)).slice(0, 200));
  const l = await layoutOf(page, await exportXml(page, 's5.bpmn'));
  console.log('S5 counts:', JSON.stringify(l.counts), 'messageFlows:', l.messageFlows.length);
  const pools = Object.entries(l.shapes).filter(([, s]) => s.type === 'participant');
  console.log('S5 pools:', JSON.stringify(pools.map(([id, s]) => `${s.name || id}: x=${s.x} y=${s.y} w=${s.w} h=${s.h}`)));
  expect(pools).toHaveLength(2);
  expect(l.messageFlows.length).toBeGreaterThanOrEqual(2);
  // Pools aligned on the left edge; unequal widths are fine (stretch), shifted-whole is not.
  expect(Math.abs(pools[0][1].x - pools[1][1].x)).toBeLessThanOrEqual(2);
  for (const [id] of pools) {
    const slr = startLeftEndRight(l, id);
    console.log('S5 scope', id, JSON.stringify(slr));
    expect(slr.startOk, `start left in ${id}`).toBe(true);
    expect(slr.endOk, `end right in ${id}`).toBe(true);
  }
  // Every flow node sits inside its pool bounds.
  for (const [, s] of FLOW_NODES(l)) {
    const pool = l.shapes[s.parent];
    if (!pool) continue;
    expect(s.x).toBeGreaterThanOrEqual(pool.x - 1);
    expect(s.x + s.w).toBeLessThanOrEqual(pool.x + pool.w + 1);
  }
  expect(overlaps(l)).toEqual([]);
  await shot(page, 's5-pools');
});

test('S5b asymmetric pools: message flow targets a far-right task (the v0.3.1 case)', async () => {
  await freshDiagram(page);
  await expect(page.locator(promptBox)).toBeVisible();
  await prompt(
    page,
    "Two pools. Pool 'Customer': start, task 'Place order', end. Pool 'Shop': start, tasks 'Check stock', 'Check credit', 'Pack items', 'Confirm order', end. Message flow from 'Place order' to 'Confirm order'.",
  );
  console.log('S5b reply:', (await lastReply(page)).slice(0, 160));
  const l = await layoutOf(page, await exportXml(page, 's5b.bpmn'));
  const pools = Object.entries(l.shapes).filter(([, s]) => s.type === 'participant');
  console.log('S5b pools:', JSON.stringify(pools.map(([id, s]) => `${s.name || id}: x=${s.x} w=${s.w}`)));
  console.log('S5b nodes:', JSON.stringify(FLOW_NODES(l).map(([, s]) => `${s.name || s.type}@${s.parent}:${s.x}`)));
  expect(pools).toHaveLength(2);
  expect(Math.abs(pools[0][1].x - pools[1][1].x)).toBeLessThanOrEqual(2);
  for (const [id] of pools) {
    const slr = startLeftEndRight(l, id);
    console.log('S5b scope', id, JSON.stringify(slr));
    expect(slr.startOk, `start left in ${id}`).toBe(true);
  }
  for (const [, s] of FLOW_NODES(l)) {
    const pool = l.shapes[s.parent];
    if (!pool) continue;
    expect(s.x).toBeGreaterThanOrEqual(pool.x - 1);
    expect(s.x + s.w).toBeLessThanOrEqual(pool.x + pool.w + 1);
  }
  expect(overlaps(l)).toEqual([]);
  await shot(page, 's5b-pools');
});

test('S6 export BPMN/SVG/PNG and re-import the XML', async () => {
  const xml = await exportXml(page, 's6.bpmn');
  expect(xml).toContain('<bpmn:definitions');
  const [svgDl] = await Promise.all([page.waitForEvent('download'), pickExport(page, 'Export SVG')]);
  const svg = fs.readFileSync(await svgDl.path(), 'utf8');
  expect(svg).toMatch(/<svg[\s>]/);
  const [pngDl] = await Promise.all([page.waitForEvent('download'), pickExport(page, 'Export PNG')]);
  const png = fs.readFileSync(await pngDl.path());
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const before = await layoutOf(page, xml);

  await freshDiagram(page);
  await expect(page.locator(promptBox)).toBeVisible();
  await page.setInputFiles('input[type=file]', path.join(OUT, 's6.bpmn'));
  const dlg = page.getByRole('dialog');
  if (await dlg.count()) {
    console.log('S6 import dialog:', (await dlg.innerText()).slice(0, 200));
    await shot(page, 's6-import-dialog');
  }
  await expect(page.locator('.djs-element').first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  const after = await layoutOf(page, await exportXml(page));
  // The renderer adds a default lane to a pool that has none (stateInvariant.ts), so lanes are not compared.
  const { lane: _beforeLanes, ...beforeCounts } = before.counts;
  const { lane: _afterLanes, ...afterCounts } = after.counts;
  expect(afterCounts).toEqual(beforeCounts);
  expect(after.messageFlows.length).toBe(before.messageFlows.length);
  await shot(page, 's6-reimported');
});

test('S7 wrong key gives a plain-language error and no crash', async ({ browser }) => {
  const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await c2.newPage();
  const errs: string[] = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('/');
  await p.getByRole('button', { name: 'I understand' }).click();
  const dialog = p.getByRole('dialog');
  // Test connection lives in Settings > AI, not in the first-run wizard.
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await p.getByRole('button', { name: 'Open settings' }).click();
  await dialog.locator('#provider').selectOption('deepseek');
  await dialog.locator('#api-key').fill('sk-00000000000000000000000000000000');
  await dialog.getByRole('button', { name: 'Test connection' }).click();
  const status = dialog.getByRole('status');
  await expect(status).toBeVisible({ timeout: 30_000 });
  console.log('S7 test-connection message:', await status.innerText());
  await dialog.getByRole('button', { name: 'Save' }).click();
  await p.waitForTimeout(5000);
  console.log('S7 after save, dialog open:', await dialog.count(), '|', (await dialog.count()) ? (await dialog.innerText()).match(/The key was not saved[^\n]*/)?.[0] : '');
  await shot(p, 's7-bad-key-settings');

  // Force the bad key into storage to exercise the generate error path.
  await p.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('bpmn-ai-storage') || '{"state":{},"version":0}');
    Object.assign(raw.state, {
      provider: 'deepseek',
      apiKey: 'sk-00000000000000000000000000000000',
      isConfigured: true,
      hasAcknowledgedPrivacy: true,
      rememberKey: true,
    });
    localStorage.setItem('bpmn-ai-storage', JSON.stringify(raw));
  });
  await p.reload();
  await expect(p.locator(promptBox)).toBeVisible();
  await p.locator(promptBox).fill('Create a one-task process');
  await p.locator(promptBox).press('Enter');
  const msg = p.getByText(/rejected the API key/i);
  await expect(msg).toBeVisible({ timeout: 60_000 });
  console.log('S7 generate error:', await msg.first().innerText());
  await expect(p.getByText('Something went wrong')).toHaveCount(0);
  await expect(p.locator(promptBox)).toBeEnabled();
  expect(errs).toEqual([]);
  await shot(p, 's7-bad-key-generate');
  await c2.close();
});
