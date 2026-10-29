// @vitest-environment node
import { BpmnModdle } from 'bpmn-moddle';
import { describe, expect, it } from 'vitest';
import { autoLayoutXml } from './autoLayout';
import swapped from './fixtures/participant-order-swapped.bpmn?raw';
import { graphToXml } from './graphToXml';
import { validateLayoutXml } from './layoutValidate';
import { normalizeRichGraph } from './richGraphNormalize';
import { richGraphToRenderGraph } from './richGraphToRender';
import { corpusCases } from './testing/layoutCorpusCases';
import { randomRichGraph } from './testing/randomGraph';

// The layout engine stacks the pools in the order the collaboration declares them (black boxes
// included), so no post-layout restack is needed.

type Box = { x: number; y: number; width: number; height: number };
type Pt = { x: number; y: number };
type Loose = Record<string, unknown>;

async function rawLayout(xml: string): Promise<string> {
  const { layoutProcess } = await import('./layoutEngine/index.js');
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
  const messages = ((collab.messageFlows ?? []) as Loose[]).map((m) => ({
    id: m.id as string,
    source: (m.sourceRef as Loose).id as string,
    target: (m.targetRef as Loose).id as string,
  }));
  return { boxes, edges, declared, messages };
}

const onBoundary = (p: Pt, b: Box) =>
  p.x >= b.x && p.x <= b.x + b.width && (p.y === b.y || p.y === b.y + b.height);

describe('participant order from the layout engine', () => {
  it('stacks the swapped fixture in declared order with orthogonal message flows on their ends', async () => {
    const xml = await rawLayout(swapped);
    expect((await validateLayoutXml(xml)).issues).toEqual([]);
    const di = await readDi(xml);
    const ys = di.declared.map((id) => di.boxes.get(id)!.y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    for (const message of di.messages) {
      const route = di.edges.get(message.id)!;
      expect(onBoundary(route[0], di.boxes.get(message.source)!)).toBe(true);
      expect(onBoundary(route[route.length - 1], di.boxes.get(message.target)!)).toBe(true);
      for (let i = 1; i < route.length; i++) {
        expect(route[i].x === route[i - 1].x || route[i].y === route[i - 1].y).toBe(true);
      }
    }
    const layout = await autoLayoutXml(swapped);
    expect(layout.ok && (await validateLayoutXml(layout.xml)).issues).toEqual([]);
  });

  it('never rejects a seeded multi-pool layout on participant order', async () => {
    let pooled = 0;
    for (let seed = 1; seed <= 240; seed += 2) {
      const input = randomRichGraph(seed, { pools: true, nestedLanes: (seed & 2) !== 0, maxElements: 6 + (seed % 13) });
      const base = graphToXml(richGraphToRenderGraph(normalizeRichGraph(input).graph));
      if ((input.pools ?? []).length < 2) continue;
      pooled += 1;
      const codes = (await validateLayoutXml(await rawLayout(base))).issues.map((i) => i.code);
      expect(codes, `seed ${seed}`).not.toContain('participant-order');
    }
    expect(pooled).toBeGreaterThan(50);
  });

  it('keeps declared order for every multi-pool corpus case, black boxes included', async () => {
    let checked = 0;
    let blackBoxes = 0;
    for (const c of await corpusCases(process.cwd())) {
      if ((c.graph.pools ?? []).length < 2) continue;
      const base = graphToXml(richGraphToRenderGraph(normalizeRichGraph(c.graph).graph));
      if (!/<bpmn:process[\s>]/.test(base)) continue; // black boxes only: nothing to lay out
      let xml: string;
      try {
        xml = await rawLayout(base);
      } catch {
        continue; // a routing failure autoLayoutXml retries with lifted boundary events
      }
      const di = await readDi(xml);
      const ys = di.declared.map((id) => di.boxes.get(id)!.y);
      expect([...ys].sort((a, b) => a - b), c.name).toEqual(ys);
      checked += 1;
      if ((c.graph.pools ?? []).some((p) => p.blackBox)) blackBoxes += 1;
    }
    expect(checked).toBeGreaterThan(100);
    expect(blackBoxes).toBeGreaterThan(0);
  }, 120_000);
});
