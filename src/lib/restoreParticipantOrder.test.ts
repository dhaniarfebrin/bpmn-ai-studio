// @vitest-environment node
import { BpmnModdle } from 'bpmn-moddle';
import { describe, expect, it } from 'vitest';
import { autoLayoutXml } from './autoLayout';
import swapped from './fixtures/participant-order-swapped.bpmn?raw';
import { graphToXml } from './graphToXml';
import { validateLayoutXml } from './layoutValidate';
import { normalizeRichGraph } from './richGraphNormalize';
import { richGraphToRenderGraph } from './richGraphToRender';
import { restoreParticipantOrder } from './restoreParticipantOrder';
import { randomRichGraph } from './testing/randomGraph';

type Box = { x: number; y: number; width: number; height: number };
type Pt = { x: number; y: number };
type Loose = Record<string, unknown>;

// The library's own layout, before any restore: it stacks the pools in the wrong order.
async function rawLayout(xml: string): Promise<string> {
  // @ts-expect-error - bpmn-auto-layout 2.0 ships no type declarations
  const { layoutProcess } = await import('bpmn-auto-layout');
  return (await layoutProcess(xml)).xml;
}

async function readDi(xml: string) {
  const { rootElement } = await new BpmnModdle().fromXML(xml);
  const defs = rootElement as Loose;
  const boxes = new Map<string, Box>();
  const edges = new Map<string, Pt[]>();
  for (const diagram of defs.diagrams as Loose[]) {
    for (const pe of (diagram.plane as Loose).planeElement as Loose[]) {
      const id = (pe.bpmnElement as Loose).id as string;
      if (pe.$type === 'bpmndi:BPMNShape') boxes.set(id, pe.bounds as Box);
      else edges.set(id, (pe.waypoint as Loose[]).map((w) => ({ x: w.x as number, y: w.y as number })));
    }
  }
  const collab = (defs.rootElements as Loose[]).find((r) => r.$type === 'bpmn:Collaboration') as Loose;
  const declared = (collab.participants as Loose[]).map((p) => p.id as string);
  const messages = (collab.messageFlows as Loose[]).map((m) => ({
    id: m.id as string,
    source: (m.sourceRef as Loose).id as string,
    target: (m.targetRef as Loose).id as string,
  }));
  return { boxes, edges, declared, messages };
}

const onBoundary = (p: Pt, b: Box) =>
  p.x >= b.x && p.x <= b.x + b.width && (p.y === b.y || p.y === b.y + b.height);

describe('restoreParticipantOrder', () => {
  it('the fixture layout breaks participant order before the restore', async () => {
    const result = await validateLayoutXml(await rawLayout(swapped));
    expect(result.issues.map((i) => i.code)).toEqual(['participant-order']);
  });

  it('restacks the pools in declared order and reroutes the message flow', async () => {
    const raw = await rawLayout(swapped);
    const fixed = await restoreParticipantOrder(raw);
    expect(fixed).not.toBe(raw);
    const validation = await validateLayoutXml(fixed);
    expect(validation.issues).toEqual([]);

    const before = await readDi(raw);
    const after = await readDi(fixed);
    const ys = after.declared.map((id) => after.boxes.get(id)!.y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    // Pool sizes and the gap between the pools stay as the library drew them.
    for (const id of after.declared) {
      expect(after.boxes.get(id)!.height).toBe(before.boxes.get(id)!.height);
      expect(after.boxes.get(id)!.x).toBe(before.boxes.get(id)!.x);
    }
    const [top, bottom] = after.declared.map((id) => after.boxes.get(id)!);
    expect(bottom.y - (top.y + top.height)).toBe(80);
    // A shape moves with its pool and keeps its offset inside it.
    const pool = (d: typeof after, id: string) => d.boxes.get(id)!;
    for (const id of ['L1', 'L2', 'L3', 's1', 't1', 't2', 't3', 'e1']) {
      expect(after.boxes.get(id)!.y - pool(after, 'P1').y).toBe(before.boxes.get(id)!.y - pool(before, 'P1').y);
      expect(after.boxes.get(id)!.x).toBe(before.boxes.get(id)!.x);
    }
    // Sequence flows moved by the same amount.
    const dy = pool(after, 'P1').y - pool(before, 'P1').y;
    expect(after.edges.get('f4')).toEqual(before.edges.get('f4')!.map((p) => ({ x: p.x, y: p.y + dy })));

    // Message flows join the bounds of their ends and stay orthogonal.
    for (const message of after.messages) {
      const route = after.edges.get(message.id)!;
      expect(onBoundary(route[0], after.boxes.get(message.source)!)).toBe(true);
      expect(onBoundary(route[route.length - 1], after.boxes.get(message.target)!)).toBe(true);
      for (let i = 1; i < route.length; i++) {
        expect(route[i].x === route[i - 1].x || route[i].y === route[i - 1].y).toBe(true);
      }
    }
  });

  it('returns a layout that is already in order untouched', async () => {
    const fixed = await restoreParticipantOrder(await rawLayout(swapped));
    expect(await restoreParticipantOrder(fixed)).toBe(fixed);
  });

  it('returns input it cannot read untouched', async () => {
    expect(await restoreParticipantOrder('<bpmn:definitions')).toBe('<bpmn:definitions');
    const noDi = swapped;
    expect(await restoreParticipantOrder(noDi)).toBe(noDi);
  });

  it('autoLayoutXml hands out the restored layout', async () => {
    const layout = await autoLayoutXml(swapped);
    expect(layout.ok).toBe(true);
    if (!layout.ok) return;
    expect((await validateLayoutXml(layout.xml)).issues).toEqual([]);
  });

  it('removes every participant-order rejection from seeded multi-pool graphs without adding issues', async () => {
    let rejected = 0;
    for (let seed = 1; seed <= 240; seed += 2) {
      const input = randomRichGraph(seed, { pools: true, nestedLanes: (seed & 2) !== 0, maxElements: 6 + (seed % 13) });
      const base = graphToXml(richGraphToRenderGraph(normalizeRichGraph(input).graph));
      const raw = await rawLayout(base);
      const before = (await validateLayoutXml(raw)).issues.map((i) => i.code);
      if (!before.includes('participant-order')) continue;
      rejected += 1;
      const after = (await validateLayoutXml(await restoreParticipantOrder(raw))).issues.map((i) => i.code);
      expect(after, `seed ${seed}`).not.toContain('participant-order');
      expect(after.filter((code) => !before.includes(code)), `seed ${seed}`).toEqual([]);
    }
    // Guards the premise: this seed range really contains rejected layouts.
    expect(rejected).toBeGreaterThan(20);
  });
});
