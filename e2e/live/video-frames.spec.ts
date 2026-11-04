import { writeFileSync } from 'node:fs';
import { test } from '@playwright/test';

const OUT = '/Users/dhaniarfebrin/Documents/Development/personal/bpmn-ai-studio/.ai/shots-video';
const only = process.env.CASE;

type Case = { name: string; height: number; local: number; scene: Record<string, unknown>; proc?: string; question?: string; lanes?: number };
const long = (s: string, n: number) => (s + ' ').repeat(Math.ceil(n / (s.length + 1))).slice(0, n).trim();
const field = (label: string, kind: string, value: string, required = false) => ({ key: label, kind, label, required, value });

const cases: Case[] = [
  { name: 'bool-no-yes', height: 1080, local: 5, scene: { kind: 'form', title: 'Fill the request', kindLabel: 'User task', laneId: 'l0', formFields: [
    field('Urgent request', 'boolean', 'No'), field('Needs approval', 'boolean', 'Yes'), field('Name', 'text', 'Budi Santoso', true), field('Amount', 'number', '15000')] } },
  { name: 'chip-long', height: 1080, local: 5, scene: { kind: 'form', title: 'Fill the request', kindLabel: 'User task', laneId: 'l0',
    chips: [{ k: 'Owner', v: 'Budi' }, { k: 'Reason', v: long('extraordinarily long chip value', 120) }, { k: 'Due', v: '2026-12-01' }, { k: 'Last', v: 'x' }],
    formFields: [field('Name', 'text', 'Budi', true)] } },
  { name: 'topbar', height: 1080, local: 5, proc: long('Very long process name for the purchasing', 90), question: long('What if the manager rejects the request after the long review', 100),
    scene: { kind: 'form', title: 'Fill the request', kindLabel: 'User task', laneId: 'l0', pos: { i: 6, n: 12 }, formFields: [field('Name', 'text', 'Budi', true)] } },
  { name: 'intro-roles', height: 1080, local: 6, lanes: 14, scene: { kind: 'intro', title: 'Purchase process overview', kindLabel: 'Overview', description: 'How a purchase request travels through the company from the first form to the final payment.', outcomeText: 'The goods are ordered and paid on time' } },
  { name: 'rule', height: 1080, local: 5, scene: { kind: 'rule', title: 'Check the discount rule for a very large customer order', kindLabel: 'Business rule', laneId: 'l0',
    chips: [{ k: 'Policy', v: 'UNIQUE' }, { k: 'Table', v: 'Discount' }], subtitle: 'The table is checked with sample values.',
    rule: { decisionName: 'Discount', hitPolicy: 'UNIQUE', index: 2, total: 6, matched: true,
      inputs: ['Customer type', 'Order total', 'Region', 'Season'].map((l, i) => ({ label: l, entry: `> ${i}00`, sample: `${i}50` })),
      outputs: ['Discount', 'Approver', 'Delivery'].map((l) => ({ label: l, value: 'value ' + l })) } } },
  { name: 'requirements', height: 1080, local: 5, scene: { kind: 'requirements', title: 'Functional requirements', kindLabel: 'Requirements', subtitle: 'Top items',
    req: { counts: [], total: 9, confirm: 1, section: { title: 'Functional', more: 4, items: [
      { id: 'FR-1', text: long('The system shall let a customer upload several documents and then review each one before submitting the whole request', 140), confirm: true },
      { id: 'FR-2', text: 'Short item', confirm: false }, { id: 'FR-3', text: long('Another medium item that spans maybe two lines of the card', 70), confirm: false }] } } } },
  { name: 'shadow-720', height: 720, local: 5, scene: { kind: 'form', title: 'Fill the request', kindLabel: 'User task', laneId: 'l0', formFields: [field('Name', 'text', 'Budi', true), field('Amount', 'number', '15000')] } },
  { name: 'shadow-1080', height: 1080, local: 5, scene: { kind: 'form', title: 'Fill the request', kindLabel: 'User task', laneId: 'l0', formFields: [field('Name', 'text', 'Budi', true), field('Amount', 'number', '15000')] } },
  { name: 'caption-45w', height: 1080, local: 3.5, scene: { kind: 'form', title: 'Fill the request', kindLabel: 'User task', laneId: 'l0', dur: 4,
    caption: Array.from({ length: 45 }, (_, i) => `w${i + 1}`).join(' ') } },
  { name: 'caption-4lines', height: 1080, local: 5, scene: { kind: 'form', title: 'Fill the request', kindLabel: 'User task', laneId: 'l0', dur: 10,
    caption: long('This caption is deliberately far too long for three lines so it must end in an ellipsis', 520) } },
  { name: 'unbroken', height: 1080, local: 5, scene: { kind: 'form', title: 'x'.repeat(60), kindLabel: 'User task', laneId: 'l0', dur: 10,
    caption: 'y'.repeat(60) + ' tail', formFields: [field('Name', 'text', 'Budi', true)] } },
];

for (const c of cases.filter((x) => !only || x.name === only)) {
  test(c.name, async ({ page }) => {
    await page.goto('/');
    const dataUrl = await page.evaluate(async (c) => {
      const { makeRenderer } = await import('/src/features/video/renderer.ts');
      const { en } = await import('/src/i18n/en.ts');
      const tr = (key: string, p?: Record<string, string | number>) =>
        ((en as Record<string, string>)[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(p?.[k] ?? ''));
      const bitmap = new OffscreenCanvas(1000, 600);
      const g = bitmap.getContext('2d')!;
      g.fillStyle = '#fff'; g.fillRect(0, 0, 1000, 600);
      g.strokeStyle = '#334155'; g.lineWidth = 2;
      for (let i = 0; i < 4; i++) g.strokeRect(80 + i * 220, 240, 120, 80);
      const geo = { vb: { x: 0, y: 0, width: 1000, height: 600 }, bitmap, scale: 1,
        boxes: { t1: { x: 80, y: 240, width: 120, height: 80, type: 'bpmn:Task' }, l0: { x: 0, y: 0, width: 1000, height: 600, type: 'bpmn:Lane' } }, flows: {} };
      const nLanes = c.lanes ?? 2;
      const lanes = Array.from({ length: nLanes }, (_, i) => ({ id: i === 0 ? 'l0' : `l${i}`, name: nLanes > 3 ? `Department number ${i + 1} of the long company name` : `Role ${i + 1}` }));
      const scene = { id: 's', kind: 'form', hl: ['t1'], laneIds: ['l0'], title: '', kindLabel: '', flows: [], chips: [], msgIn: [], msgOut: [],
        accent: 'primary', dur: 10, caption: 'A caption that explains what happens in this scene to the viewer.', cues: [],
        walkedEl: [], walkedFlow: [], altEl: [], altFlow: [], pos: { i: 3, n: 5 }, ...c.scene };
      const scenario = { id: 'x', group: c.question ? 'alt' : 'main', title: 'T', question: c.question, outcome: 'ok', outcomeText: '', accent: 'primary', scenes: [scene], estSeconds: 10 };
      const k = c.height / 1080;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(1920 * k); canvas.height = c.height;
      const r = makeRenderer({ ctx: canvas.getContext('2d')!, width: canvas.width, height: canvas.height, geo, lanes,
        processName: c.proc ?? 'Purchase process', scenario, tr } as never);
      r.drawFrame(c.local);
      return canvas.toDataURL('image/png');
    }, c);
    writeFileSync(`${OUT}/${c.name}.png`, Buffer.from(dataUrl.split(',')[1], 'base64'));
  });
}
