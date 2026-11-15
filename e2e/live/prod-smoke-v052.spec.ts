import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';

// Production smoke for v0.5.2 (app v0.5.1). Never prints, logs or writes the key.
const KEY = process.env.LIVE_EVAL_KEY || '';
const PROVIDER = process.env.LIVE_EVAL_PROVIDER || 'deepseek';
const OUT = process.env.PROD_SMOKE_OUT || path.resolve('.ai/tasks/prod-smoke-v052');
const SHOTS = path.join(OUT, 'shots');
const XML = path.join(OUT, 'xml');
const GEN_TIMEOUT = 150_000;
const promptBox = 'textarea[placeholder^="Describe"]';
const GRAPH_KEY = 'bpmn-studio.richGraph.v2';
const CHAT_KEY = 'bpmn-studio.chat.v1';
const mask = (s: string) => (KEY ? s.split(KEY).join('***') : s);

const consoleIssues: string[] = [];
const failedRequests: string[] = [];
const cspViolations: string[] = [];
const llmModels: string[] = [];
let storedConfig = ''; // in memory only
let ctx: BrowserContext;
let page: Page;

function watch(p: Page) {
  p.on('console', (m) => {
    if (m.type() === 'error' || /content security policy/i.test(m.text()))
      consoleIssues.push(mask(m.text()).slice(0, 300));
  });
  p.on('pageerror', (e) => consoleIssues.push(mask(`pageerror: ${e.message}`).slice(0, 300)));
  p.on('requestfailed', (r) => failedRequests.push(mask(`${r.url().split('?')[0]} ${r.failure()?.errorText}`)));
  p.on('response', (r) => {
    if (r.status() >= 400) failedRequests.push(`${r.status()} ${r.url().split('?')[0]}`);
  });
  p.on('request', (r) => {
    if (r.method() === 'POST' && /chat\/completions/.test(r.url())) {
      try {
        llmModels.push(JSON.parse(r.postData() || '{}').model);
      } catch {
        /* ignore */
      }
    }
  });
}

async function cspWatch(p: Page) {
  await p.addInitScript(() => {
    (window as any).__csp = [];
    document.addEventListener('securitypolicyviolation', (e) =>
      (window as any).__csp.push(`${e.violatedDirective} blocked=${e.blockedURI} src=${e.sourceFile}:${e.lineNumber} disposition=${e.disposition} sample=${(e.sample || '').slice(0, 60)}`.slice(0, 300)),
    );
  });
}
const collectCsp = async (p: Page) => {
  const v: string[] = await p.evaluate(() => (window as any).__csp || []).catch(() => []);
  cspViolations.push(...v);
};

const shot = (p: Page, name: string) => p.screenshot({ path: path.join(SHOTS, `${name}.png`) });
const chatLen = (p: Page) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]').length, CHAT_KEY);
const lastReply = (p: Page) =>
  p.evaluate((k) => {
    const chat = JSON.parse(localStorage.getItem(k) || '[]');
    return (chat[chat.length - 1]?.display ?? '') as string;
  }, CHAT_KEY);

async function prompt(p: Page, text: string) {
  const before = await chatLen(p);
  const box = p.locator(promptBox);
  await box.fill(text);
  await box.press('Enter');
  await p.waitForFunction(
    ([n, k]) => {
      const chat = JSON.parse(localStorage.getItem(k as string) || '[]');
      return chat.length > (n as number) && chat[chat.length - 1]?.role === 'assistant';
    },
    [before, CHAT_KEY] as const,
    { timeout: GEN_TIMEOUT },
  );
  await p.waitForTimeout(1500);
}

async function dismissDialog(p: Page, name: RegExp) {
  const dlg = p.getByRole('dialog');
  if (await dlg.count()) await dlg.getByRole('button', { name }).first().click();
}

async function exportXml(p: Page, save?: string) {
  const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Export BPMN' }).click()]);
  const xml = fs.readFileSync((await dl.path())!, 'utf8');
  if (save) fs.writeFileSync(path.join(XML, save), xml);
  return xml;
}

type Shape = { x: number; y: number; w: number; h: number; type: string; name: string };
async function shapesOf(p: Page, xml: string): Promise<Record<string, Shape>> {
  return p.evaluate((src) => {
    const doc = new DOMParser().parseFromString(src, 'text/xml');
    const byId: Record<string, Element> = {};
    doc.querySelectorAll('[id]').forEach((e) => (byId[e.getAttribute('id')!] = e));
    const out: Record<string, any> = {};
    for (const s of Array.from(doc.getElementsByTagNameNS('*', 'BPMNShape'))) {
      const id = s.getAttribute('bpmnElement')!;
      const b = s.getElementsByTagNameNS('*', 'Bounds')[0];
      const el = byId[id];
      if (!b || !el) continue;
      out[id] = { x: +b.getAttribute('x')!, y: +b.getAttribute('y')!, w: +b.getAttribute('width')!, h: +b.getAttribute('height')!, type: el.localName, name: el.getAttribute('name') || '' };
    }
    return out;
  }, xml);
}

// Edge waypoint audit run inside the browser: [edgeId, waypointCount][] for every BPMNEdge.
async function edgeWaypoints(p: Page, xml: string): Promise<[string, number][]> {
  return p.evaluate((src) => {
    const doc = new DOMParser().parseFromString(src, 'text/xml');
    return Array.from(doc.getElementsByTagNameNS('*', 'BPMNEdge')).map(
      (e) => [e.getAttribute('bpmnElement')!, e.getElementsByTagNameNS('*', 'waypoint').length] as [string, number],
    );
  }, xml);
}

async function freshPage(viewport = { width: 1440, height: 900 }, configure = true): Promise<Page> {
  const c = await ctx.browser()!.newContext({ viewport, acceptDownloads: true });
  const p = await c.newPage();
  watch(p);
  await cspWatch(p);
  if (configure) {
    await p.addInitScript(
      ([cfg, g, ch]) => {
        if (!localStorage.getItem('bpmn-ai-storage')) localStorage.setItem('bpmn-ai-storage', cfg as string);
        void g;
        void ch;
      },
      [storedConfig, GRAPH_KEY, CHAT_KEY],
    );
  }
  return p;
}

async function resetDiagram(p: Page) {
  await p.evaluate(([g, c]) => { localStorage.removeItem(g); localStorage.removeItem(c); }, [GRAPH_KEY, CHAT_KEY]);
  await p.reload();
  await expect(p.locator(promptBox)).toBeVisible();
}

// Transient network errors (connection closed) retry up to 3 times; noted in the report.
async function gotoRetry(p: Page, url = '/') {
  for (let i = 0; ; i++) {
    try {
      return await p.goto(url);
    } catch (e) {
      if (i >= 2) throw e;
      console.log('gotoRetry after:', String(e).split('\n')[0]);
      await p.waitForTimeout(1500);
    }
  }
}

const engineSel = (p: Page) => p.getByLabel('Engine', { exact: true });

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  expect(KEY, 'LIVE_EVAL_KEY missing').not.toBe('');
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.mkdirSync(XML, { recursive: true });
  ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 900 } });
  page = await ctx.newPage();
  watch(page);
  await cspWatch(page);
});

test.afterAll(async () => {
  await collectCsp(page);
  const report = { consoleIssues, failedRequests, cspViolations, llmModelsSeen: [...new Set(llmModels)] };
  fs.writeFileSync(path.join(OUT, 'console-network.json'), mask(JSON.stringify(report, null, 1)));
  console.log('CONSOLE_ISSUES', mask(JSON.stringify(consoleIssues, null, 1)));
  console.log('FAILED_REQUESTS', JSON.stringify(failedRequests, null, 1));
  console.log('CSP_VIOLATIONS', JSON.stringify(cspViolations));
  await ctx?.close();
});

test('A1 enter key via Settings, generate two-pool diagram', async () => {
  const res = await page.goto('/');
  expect(res?.status()).toBe(200);
  await expect(page.getByRole('dialog')).toContainText('Before you start');
  await page.getByRole('button', { name: 'I understand' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Connect your AI');
  await dialog.getByRole('button', { name: /^(Change|Ubah)$/ }).click();
  await dialog.locator('#provider').selectOption(PROVIDER);
  await dialog.locator('#api-key').fill(KEY);
  await dialog.getByRole('button', { name: 'Connect' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  storedConfig = await page.evaluate(() => localStorage.getItem('bpmn-ai-storage') || '');
  expect(storedConfig.length).toBeGreaterThan(10);
  await expect(page.locator(promptBox)).toBeVisible();
  await shot(page, 'a1-configured-empty');

  await prompt(
    page,
    "Create a collaboration with two pools. Pool 'Customer': start, task 'Place order', task 'Receive goods', end. Pool 'Shop': start, task 'Confirm order', task 'Ship goods', end. Message flows: 'Place order' to 'Confirm order', and 'Ship goods' to 'Receive goods'.",
  );
  console.log('A1 reply:', (await lastReply(page)).slice(0, 160));
  await collectCsp(page);
  console.log('A1 csp so far:', JSON.stringify(cspViolations));
  await dismissDialog(page, /Apply change/);
  // Probe a possible race: export right after the reply (+1.5s), then again once settled.
  const early = await exportXml(page, 'a1-two-pools-early.bpmn');
  await page.waitForTimeout(4000);
  const xml = await exportXml(page, 'a1-two-pools.bpmn');
  console.log('A1 messageFlows early/settled:', (early.match(/messageFlow /g) || []).length, (xml.match(/messageFlow /g) || []).length);
  const shapes = await shapesOf(page, xml);
  const pools = Object.values(shapes).filter((s) => s.type === 'participant');
  console.log('A1 pools:', JSON.stringify(pools.map((p) => p.name)), 'messageFlows:', (xml.match(/<bpmn:messageFlow /g) || []).length);
  expect(pools).toHaveLength(2);
  expect((xml.match(/<bpmn:messageFlow /g) || []).length).toBeGreaterThanOrEqual(2);
  await shot(page, 'a1-two-pools');
});

test('A2 move a shape, reload, position survives', async () => {
  const before = await shapesOf(page, await exportXml(page));
  const [id, s] = Object.entries(before).find(([, v]) => /task$/i.test(v.type) && /place order/i.test(v.name))!;
  const el = page.locator(`g.djs-shape[data-element-id="${id}"]`).first();
  const box = (await el.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 40, cy + 15, { steps: 8 });
  await page.mouse.move(cx + 80, cy + 30, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  const moved = (await shapesOf(page, await exportXml(page)))[id];
  console.log('A2 before', s.x, s.y, 'moved', moved.x, moved.y);
  expect(Math.abs(moved.x - s.x) + Math.abs(moved.y - s.y)).toBeGreaterThan(20);
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await page.waitForTimeout(1500);
  const after = (await shapesOf(page, await exportXml(page)))[id];
  console.log('A2 after reload', after.x, after.y);
  expect(Math.abs(after.x - moved.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(after.y - moved.y)).toBeLessThanOrEqual(2);
  await shot(page, 'a2-moved-reloaded');
});

test('A3 read-only question leaves the graph unchanged', async () => {
  const before = await exportXml(page);
  const graphBefore = await page.evaluate((k) => localStorage.getItem(k), GRAPH_KEY);
  await prompt(page, 'Question only, do not change the diagram: which steps does the Shop pool contain?');
  const reply = await lastReply(page);
  console.log('A3 reply:', reply.slice(0, 200));
  await dismissDialog(page, /Cancel|Discard|Keep/);
  await page.waitForTimeout(1000);
  const after = await exportXml(page);
  const sb = await shapesOf(page, before);
  const sa = await shapesOf(page, after);
  expect(Object.keys(sa).sort()).toEqual(Object.keys(sb).sort());
  for (const id of Object.keys(sb)) {
    expect(sa[id].x, `x ${id}`).toBe(sb[id].x);
    expect(sa[id].y, `y ${id}`).toBe(sb[id].y);
  }
  const graphAfter = await page.evaluate((k) => localStorage.getItem(k), GRAPH_KEY);
  const strip = (g: string | null) => JSON.stringify(JSON.parse(g || 'null')?.graph?.elements?.map((e: any) => [e.id, e.name]));
  expect(strip(graphAfter)).toBe(strip(graphBefore));
  await shot(page, 'a3-readonly-question');
});

test('A4 one edit, Undo AI change, then redo', async () => {
  const before = await shapesOf(page, await exportXml(page));
  await prompt(page, "Add a task named 'Send invoice' right after 'Ship goods' in the Shop pool.");
  console.log('A4 reply:', (await lastReply(page)).slice(0, 160));
  await dismissDialog(page, /Apply change/);
  await page.waitForTimeout(1500);
  const edited = await shapesOf(page, await exportXml(page, 'a4-edited.bpmn'));
  const added = Object.values(edited).filter((s) => /send invoice/i.test(s.name));
  expect(added).toHaveLength(1);
  const card = page.getByTestId('prompt-card');
  await card.getByRole('button', { name: /^Undo last AI change/ }).click();
  await dismissDialog(page, /Restore diagram/);
  await page.waitForTimeout(1500);
  const undone = await shapesOf(page, await exportXml(page));
  expect(Object.keys(undone).sort()).toEqual(Object.keys(before).sort());
  for (const [id, b] of Object.entries(before)) {
    expect(Math.abs(undone[id].x - b.x), `x ${id}`).toBeLessThanOrEqual(2);
    expect(Math.abs(undone[id].y - b.y), `y ${id}`).toBeLessThanOrEqual(2);
  }
  await shot(page, 'a4-undone');
  await card.getByRole('button', { name: 'Redo AI change' }).click();
  await dismissDialog(page, /Restore|Re-apply|Apply/);
  await page.waitForTimeout(1500);
  const redone = await shapesOf(page, await exportXml(page));
  expect(Object.values(redone).filter((s) => /send invoice/i.test(s.name))).toHaveLength(1);
  await shot(page, 'a4-redone');
});

test('A5 import .bpmn, export .bpmn / .svg / .png', async () => {
  await resetDiagram(page);
  await page.setInputFiles('input[type=file]', path.resolve('e2e/fixtures/coverage-valid.bpmn'));
  await expect(page.locator('.djs-element').first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  const xml = await exportXml(page, 'a5-reexport.bpmn');
  expect(xml).toContain('definitions');
  const [svgDl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export SVG' }).click()]);
  const svg = fs.readFileSync((await svgDl.path())!, 'utf8');
  expect(svg).toMatch(/<svg[\s>]/);
  const [pngDl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export PNG' }).click()]);
  const png = fs.readFileSync((await pngDl.path())!);
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  console.log('A5 bytes bpmn/svg/png:', xml.length, svg.length, png.length);
  await shot(page, 'a5-imported');
});

// ---- B7 / B8: layout ----
type Rect = { x: number; y: number; w: number; h: number };
async function rectOf(p: Page, sel: string): Promise<Rect | null> {
  const loc = p.locator(sel).first();
  if (!(await loc.count()) || !(await loc.isVisible())) return null;
  const b = (await loc.boundingBox())!;
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}
async function geometry(p: Page) {
  const content = await p.getByTestId('canvas-overlay').evaluate((el) => {
    const b = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return { left: b.left + parseFloat(st.paddingLeft), right: b.right - parseFloat(st.paddingRight) };
  });
  const card = await rectOf(p, '[data-testid="prompt-card"]');
  const toggle = await rectOf(p, '[data-testid="assistant-toggle"]');
  const panel = await rectOf(p, '[data-testid="assistant-panel"]');
  const centerDelta = card ? Math.abs(card.x + card.w / 2 - (content.left + content.right) / 2) : NaN;
  const sep = (a: Rect | null, b: Rect | null) => {
    if (!a || !b) return null;
    const dx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0);
    const dy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0);
    return Math.round(Math.hypot(dx, dy) * 10) / 10;
  };
  const toggleLabelVisible = toggle
    ? await p.locator('.chat-toggle-label').first().evaluate((e) => e.getBoundingClientRect().width > 2)
    : null;
  return { centerDelta: Math.round(centerDelta * 10) / 10, card, toggle, panel, content, panelToCard: sep(panel, card), toggleToCard: sep(toggle, card), panelToToggle: sep(panel, toggle), toggleLabelVisible };
}

const VPS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 900 },
  { width: 1024, height: 768 },
];
const layoutRows: string[] = [];
const layoutFindings: string[] = [];

test('B7/B8 composer centred, assistant toggle corner, panel gap, narrow icon+count', async () => {
  // Generated page = the main `page`: one reply exists (A flows). Rebuild a small diagram without extra LLM cost via import.
  // empty state: fresh pages per viewport.
  const results: any[] = [];
  for (const vp of VPS) {
    const p = await freshPage(vp);
    await gotoRetry(p);
    await expect(p.locator(promptBox)).toBeVisible();
    await p.waitForTimeout(800);
    const empty = await geometry(p);
    results.push({ vp: `${vp.width}x${vp.height}`, state: 'empty', ...empty });
    if (vp.width === 1440) {
      expect(await p.locator(promptBox).getAttribute('placeholder')).toBe('Describe a process in your own words…');
      expect(await p.locator(promptBox).getAttribute('title')).toContain('Shift+Enter');
      await shot(p, 'b7-empty-1440');
    }
    // Properties panel open at 1280 (empty).
    if (vp.width === 1280) {
      await p.getByRole('button', { name: 'Show Properties Panel' }).click();
      await p.waitForTimeout(800);
      results.push({ vp: '1280x900+props', state: 'empty', ...(await geometry(p)) });
      await shot(p, 'b7-empty-1280-props');
    }
    await p.context().close();
  }

  // After first reply: main page has chat history (A flows replies exist). Import keeps chat; use main page.
  await gotoRetry(page);
  await expect(page.locator(promptBox)).toBeVisible();
  await page.waitForTimeout(800);
  const toggle = page.getByTestId('assistant-toggle');
  await expect(toggle).toBeVisible();
  for (const vp of VPS) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(600);
    for (const open of [true, false]) {
      const expanded = (await toggle.getAttribute('aria-expanded')) === 'true';
      if (expanded !== open) await toggle.click();
      await page.waitForTimeout(400);
      results.push({ vp: `${vp.width}x${vp.height}`, state: open ? 'panel-open' : 'panel-closed', ...(await geometry(page)) });
      await shot(page, `b7-${vp.width}-${open ? 'open' : 'closed'}`);
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  await page.waitForTimeout(900);
  for (const open of [true, false]) {
    const expanded = (await toggle.getAttribute('aria-expanded')) === 'true';
    if (expanded !== open) await toggle.click();
    await page.waitForTimeout(400);
    results.push({ vp: '1280x900+props', state: open ? 'panel-open' : 'panel-closed', ...(await geometry(page)) });
    await shot(page, `b7-1280-props-${open ? 'open' : 'closed'}`);
  }
  // restore
  await page.getByRole('button', { name: /Hide Properties Panel|Collapse/i }).first().click().catch(() => {});
  await page.setViewportSize({ width: 1440, height: 900 });

  for (const r of results)
    layoutRows.push(`${r.vp} | ${r.state} | centerDelta=${r.centerDelta} | toggleToCard=${r.toggleToCard} | panelToCard=${r.panelToCard} | panelToToggle=${r.panelToToggle} | labelVisible=${r.toggleLabelVisible}`);
  console.log('LAYOUT\n' + layoutRows.join('\n'));
  fs.writeFileSync(path.join(OUT, 'layout-measurements.json'), JSON.stringify(results, null, 1));
  for (const r of results) {
    if (!(r.centerDelta <= 2)) layoutFindings.push(`${r.vp} ${r.state}: card centre delta ${r.centerDelta} > 2`);
    if (r.toggleToCard !== null && r.toggleToCard < 16) layoutFindings.push(`${r.vp} ${r.state}: toggle-to-card gap ${r.toggleToCard} < 16`);
    if (r.panelToCard !== null && r.panelToCard < 16) layoutFindings.push(`${r.vp} ${r.state}: panel-to-card gap ${r.panelToCard} < 16`);
  }
});

test('B8 composer footer: undo/redo in footer, model select works and is used', async () => {
  await resetDiagram(page);
  await page.setInputFiles('input[type=file]', path.resolve('e2e/fixtures/coverage-valid.bpmn'));
  await expect(page.locator('.djs-element').first()).toBeVisible({ timeout: 20_000 });
  const card = page.getByTestId('prompt-card');
  const footer = page.getByTestId('composer-footer');
  const opts = await page.locator('#model-float option').evaluateAll((os) => os.map((o) => [(o as HTMLOptionElement).value, o.textContent]));
  console.log('B8 model options:', JSON.stringify(opts));
  const target = opts[opts.length - 1][0] as string; // last option: not the default
  expect(target).not.toBe('');
  await page.selectOption('#model-float', target);
  await expect(page.locator('#model-float')).toHaveValue(target);
  const before = llmModels.length;
  // The pro model is slow: confirm the request carries the chosen model, then cancel it to save cost.
  await page.locator(promptBox).fill('Question only, do not change the diagram: how many tasks are in it?');
  await page.locator(promptBox).press('Enter');
  await expect.poll(() => llmModels.length, { timeout: 30_000 }).toBeGreaterThan(before);
  const used = llmModels.slice(before);
  console.log('B8 model used in request:', JSON.stringify(used), 'selected:', target);
  expect(used.every((m) => m === target)).toBe(true);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator(promptBox)).toBeEnabled({ timeout: 15_000 });
  await page.selectOption('#model-float', '');
  await prompt(page, "Add a service task named 'Notify Legal' after 'Manual check' and connect it.");
  console.log('B8 edit reply:', (await lastReply(page)).slice(0, 160), '| dialogs:', await page.getByRole('dialog').count());
  await dismissDialog(page, /Apply change/);
  await page.waitForTimeout(1500);
  await shot(page, 'b8-footer-after-edit');
  const undo = footer.getByRole('button', { name: /^Undo last AI change/ });
  console.log('B8 undo in footer:', await undo.count(), '| undo visible text:', JSON.stringify((await undo.innerText().catch(() => '')).trim()));
  expect(await undo.count()).toBe(1);
  await undo.click();
  await dismissDialog(page, /Restore diagram/);
  await page.waitForTimeout(1200);
  const redo = footer.getByRole('button', { name: 'Redo AI change' });
  console.log('B8 redo in footer:', await redo.count(), '| text:', JSON.stringify((await redo.innerText().catch(() => '')).trim()));
  expect(await redo.count()).toBe(1);
  await shot(page, 'b8-footer-after-undo');
  void card;
});

// ---- B9 / B10: engines ----
const TARGETS: Record<string, string> = { c7: 'Camunda 7', c8: 'Camunda 8' };

for (const target of ['c7', 'c8'] as const) {
  test(`B9 ${target}: generate with annotation, export, waypoints`, async () => {
    await resetDiagram(page);
    await engineSel(page).selectOption(target);
    await page.waitForTimeout(500);
    await prompt(
      page,
      "Create a loan approval process: start, user task 'Review application', exclusive gateway 'Approved?', if yes service task 'Pay out loan' then end 'Paid', if no end 'Rejected'. Add a text annotation 'Check credit score first' attached to 'Review application'.",
    );
    console.log(`B9 ${target} reply:`, (await lastReply(page)).slice(0, 140));
    await dismissDialog(page, /Apply change/);
    await page.waitForTimeout(1000);
    const xml = await exportXml(page, `b9-${target}-generated.bpmn`);
    const edges = await edgeWaypoints(page, xml);
    const bad = edges.filter(([, n]) => n < 2);
    console.log(`B9 ${target} edges=${edges.length} edgesUnder2Waypoints=${JSON.stringify(bad)} annotation=${/<bpmn:textAnnotation /.test(xml)} association=${/<bpmn:association /.test(xml)}`);
    expect(edges.length).toBeGreaterThan(0);
    expect(bad).toEqual([]);
    expect(xml).toContain(target === 'c7' ? 'camunda' : 'zeebe');
    await shot(page, `b9-${target}-generated`);
  });
}

test('B9 c7 annotation from imported fixture (loan-granting), export', async () => {
  await resetDiagram(page);
  await page.setInputFiles('input[type=file]', path.resolve('src/lib/fixtures/camunda/c7/loan-granting.bpmn'));
  await expect(page.locator('.djs-element').first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  const xml = await exportXml(page, 'b9-c7-loan-annotation.bpmn');
  const edges = await edgeWaypoints(page, xml);
  console.log('B9 c7 loan: annotation', /<bpmn:textAnnotation /.test(xml), 'edges', edges.length, 'under2', JSON.stringify(edges.filter(([, n]) => n < 2)));
  expect(edges.filter(([, n]) => n < 2)).toEqual([]);
  expect(/<bpmn:textAnnotation /.test(xml)).toBe(true);
  await shot(page, 'b9-c7-loan-annotation');
});

for (const [target, file] of [['c8', 'partial-c8.bpmn'], ['c7', 'partial-c7.bpmn']] as const) {
  test(`B10 ${target}: import ${file}, placeholder banner, export`, async () => {
    await resetDiagram(page);
    await page.setInputFiles('input[type=file]', path.resolve('src/lib/fixtures/smoke', file));
    await expect(page.locator('.djs-element').first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(2000);
    await dismissDialog(page, /Import|Continue|OK|Apply/);
    const engineValue = await engineSel(page).inputValue();
    console.log(`B10 ${target} engine select value:`, engineValue);
    expect(engineValue).toBe(target);
    const summary = page.getByTestId('placeholder-summary');
    await expect(summary).toBeVisible();
    console.log(`B10 ${target} summary:`, (await summary.innerText()).replace(/\s+/g, ' '));
    await summary.getByRole('button', { name: /Show which/ }).click();
    const list = page.getByTestId('placeholder-list');
    await expect(list).toBeVisible();
    const listed = (await list.innerText()).replace(/\n+/g, ' | ');
    console.log(`B10 ${target} placeholder list:`, listed);
    await shot(page, `b10-${target}-banner`);
    const xml = await exportXml(page, `b10-${target}-export.bpmn`);
    const edges = await edgeWaypoints(page, xml);
    console.log(`B10 ${target} edges=${edges.length} under2=${JSON.stringify(edges.filter(([, n]) => n < 2))}`);
    expect(edges.filter(([, n]) => n < 2)).toEqual([]);
    const empties = xml.match(/<zeebe:script\s*\/>|<zeebe:calledDecision[^>]*\/>|<zeebe:loopCharacteristics[^>]*\/>|[\w:]+=""/g) || [];
    console.log(`B10 ${target} empty-ish attrs/elements in export:`, JSON.stringify(empties));
    const emptyTimers = xml.match(/<bpmn:time(Duration|Date|Cycle)[^>]*\/>|<bpmn:time(Duration|Date|Cycle)[^>]*>\s*<\/bpmn:time/g) || [];
    expect(emptyTimers).toEqual([]);
    expect(xml.match(/<zeebe:script\s*\/>/g) || []).toEqual([]);
  });
}

test('P1 probe: export timing vs canvas, repeat two-pool generation x3', async () => {
  for (let i = 1; i <= 3; i++) {
    await resetDiagram(page);
    await prompt(
      page,
      "Create a collaboration with two pools. Pool 'Customer': start, task 'Place order', task 'Receive goods', end. Pool 'Shop': start, task 'Confirm order', task 'Ship goods', end. Message flows: 'Place order' to 'Confirm order', and 'Ship goods' to 'Receive goods'.",
    );
    await dismissDialog(page, /Apply change/);
    const early = await exportXml(page, `p1-run${i}-early.bpmn`);
    const canvasConns = await page.locator('g.djs-connection').count();
    await page.waitForTimeout(4000);
    const late = await exportXml(page, `p1-run${i}-late.bpmn`);
    const n = (x: string) => (x.match(/messageFlow /g) || []).length;
    const seq = (x: string) => (x.match(/<bpmn:sequenceFlow /g) || []).length;
    console.log(`P1 run${i}: early msgFlows=${n(early)} seq=${seq(early)} | late msgFlows=${n(late)} seq=${seq(late)} | canvas connections(early)=${canvasConns}`);
  }
});

test('SUMMARY layout findings (B7/B8 criteria)', async () => {
  console.log('LAYOUT_FINDINGS', JSON.stringify(layoutFindings, null, 1));
  expect(layoutFindings).toEqual([]);
});
