// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { graphToXml } from '../graphToXml';
import { layoutQuality } from '../layoutQuality';
import { normalizeRichGraph } from '../richGraphNormalize';
import type { RichGraph } from '../richGraphSchema';
import { richGraphToRenderGraph } from '../richGraphToRender';
import { corpusGraph } from '../testing/layoutCorpus';
import { corpusCases, renderCase } from '../testing/layoutCorpusCases';

// The engine (fork F3) gives all pools one left edge and one width, routes message flows clear of
// the pools in between and of other flows, and puts their names in the gaps between pools.

// Null where the engine needs the app's boundary-event retry (autoLayoutXml); the corpus test
// covers those.
async function engineLayout(graph: RichGraph): Promise<string | null> {
  const { layoutProcess } = await import('./index.js');
  try {
    return (await layoutProcess(graphToXml(richGraphToRenderGraph(normalizeRichGraph(graph).graph)))).xml;
  } catch {
    return null;
  }
}

const messageIds = (xml: string) => new Set([...xml.matchAll(/<bpmn:messageFlow id="([^"]+)"/g)].map((m) => m[1]));

describe('pools and message flows from the layout engine', () => {
  it('aligns every pool and keeps message flows out of foreign pools, off other flows and their names off borders', async () => {
    const problems: string[] = [];
    let checked = 0;
    for (const c of await corpusCases(process.cwd())) {
      const pools = c.graph.pools ?? [];
      // Black boxes only: nothing for the engine to lay out (autoLayoutXml skips it).
      if (pools.length < 2 || pools.every((p) => p.blackBox)) continue;
      const xml = await engineLayout(c.graph);
      if (!xml) continue;
      checked += 1;
      const ids = messageIds(xml);
      const q = await layoutQuality(xml);
      const own = (line: string) => line.split(' ').slice(1).some((id) => ids.has(id));
      problems.push(
        ...q.defects.filter((d) => /^(poolMisaligned|messageThroughPool)/.test(d)).map((d) => `${c.name}: ${d}`),
        ...q.notes.filter((n) => /^(sharedSegments|labelOnBorder|labelOver)/.test(n) && own(n)).map((n) => `${c.name}: ${n}`),
      );
    }
    expect(checked).toBeGreaterThan(100);
    expect(problems).toEqual([]);
  }, 600_000);

  it('keeps the message-flow names of seeds 68 and 85 off the pool borders', async () => {
    for (const seed of [68, 85]) {
      const { xml } = await renderCase(corpusGraph(seed));
      expect((await layoutQuality(xml)).notes.filter((n) => n.startsWith('labelOnBorder'))).toEqual([]);
    }
  });
});

// The first column of a pool is where its process starts. A pool aligned to a message flow further
// right is stretched at that flow's endpoint, not moved whole (fork F6).
const POOL_HEADER = 30;
function startGap(xml: string): number {
  const shapes = [
    ...xml.matchAll(/<bpmndi:BPMNShape[^>]*bpmnElement="([^"]+)"[^>]*>\s*<dc:Bounds x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="([\d.-]+)"/g),
  ].map((m) => ({ id: m[1], x: +m[2], y: +m[3], w: +m[4], h: +m[5] }));
  const pools = [...xml.matchAll(/<bpmn:participant id="([^"]+)"/g)].map((m) => m[1]);
  const lanes = new Set([...xml.matchAll(/<bpmn:lane id="([^"]+)"/g)].map((m) => m[1]));
  let widest = 0;
  for (const pool of shapes.filter((shape) => pools.includes(shape.id))) {
    const inside = shapes.filter(
      (shape) => !pools.includes(shape.id) && !lanes.has(shape.id) && shape.y >= pool.y && shape.y + shape.h <= pool.y + pool.h,
    );
    if (inside.length) widest = Math.max(widest, Math.min(...inside.map((shape) => shape.x)) - pool.x - POOL_HEADER);
  }
  return widest;
}

const at = (xml: string, id: string) => {
  const m = xml.match(new RegExp(`bpmnElement="${id}"[^>]*>\\s*<dc:Bounds x="([\\d.-]+)" y="([\\d.-]+)" width="([\\d.-]+)"`));
  if (!m) throw new Error(`no shape ${id}`);
  return { x: +m[1], y: +m[2], w: +m[3] };
};

const meta = { createdAt: '2026-10-29T00:00:00Z', updatedAt: '2026-10-29T00:00:00Z', originalPrompt: 'x', editHistory: [] };
const orderGraph: RichGraph = {
  version: 1,
  description: 'Order',
  meta,
  process: { id: 'P', name: 'Order', kind: 'collaboration' },
  pools: [
    { id: 'p_c', name: 'Customer' },
    { id: 'p_s', name: 'Shop' },
  ],
  lanes: [
    { id: 'l_c', name: 'Customer', order: 0, poolId: 'p_c' },
    { id: 'l_s', name: 'Shop', order: 0, poolId: 'p_s' },
  ],
  elements: [
    { id: 'c_s', type: 'bpmn:StartEvent', name: 'Start', laneId: 'l_c' },
    { id: 'c_send', type: 'bpmn:SendTask', name: 'Send order', laneId: 'l_c' },
    { id: 'c_recv', type: 'bpmn:ReceiveTask', name: 'Receive notification', laneId: 'l_c' },
    { id: 'c_e', type: 'bpmn:EndEvent', name: 'Done', laneId: 'l_c' },
    { id: 's_s', type: 'bpmn:StartEvent', name: 'Order received', laneId: 'l_s' },
    { id: 's_chk', type: 'bpmn:Task', name: 'Check stock', laneId: 'l_s' },
    { id: 's_gw', type: 'bpmn:ExclusiveGateway', name: 'In stock?', laneId: 'l_s' },
    { id: 's_bo', type: 'bpmn:Task', name: 'Create backorder', laneId: 'l_s' },
    { id: 's_ship', type: 'bpmn:Task', name: 'Ship order', laneId: 'l_s' },
    { id: 's_mg', type: 'bpmn:ExclusiveGateway', name: 'Merged', laneId: 'l_s' },
    { id: 's_n', type: 'bpmn:SendTask', name: 'Notify customer', laneId: 'l_s' },
    { id: 's_e', type: 'bpmn:EndEvent', name: 'Done', laneId: 'l_s' },
  ],
  flows: [
    { id: 'c1', from: 'c_s', to: 'c_send', kind: 'sequence' },
    { id: 'c2', from: 'c_send', to: 'c_recv', kind: 'sequence' },
    { id: 'c3', from: 'c_recv', to: 'c_e', kind: 'sequence' },
    { id: 's1', from: 's_s', to: 's_chk', kind: 'sequence' },
    { id: 's2', from: 's_chk', to: 's_gw', kind: 'sequence' },
    { id: 's3', from: 's_gw', to: 's_bo', kind: 'sequence', default: true, label: 'No' },
    { id: 's4', from: 's_gw', to: 's_ship', kind: 'sequence', label: 'Yes' },
    { id: 's5', from: 's_bo', to: 's_mg', kind: 'sequence' },
    { id: 's6', from: 's_ship', to: 's_mg', kind: 'sequence' },
    { id: 's7', from: 's_mg', to: 's_n', kind: 'sequence' },
    { id: 's8', from: 's_n', to: 's_e', kind: 'sequence' },
    { id: 'm1', from: 'c_send', to: 'p_s', kind: 'message' },
    { id: 'm2', from: 's_n', to: 'c_recv', kind: 'message' },
  ],
};

describe('a pool aligned to a message flow keeps its start at the left', () => {
  it('stretches the customer between its two message flows instead of moving it', async () => {
    const { xml } = await renderCase(orderGraph);
    const start = at(xml, 'c_s');
    const send = at(xml, 'c_send');
    const recv = at(xml, 'c_recv');
    const notify = at(xml, 's_n');
    // Both pools start in the same column; the receive step still sits right above the notice it waits for.
    expect(start.x).toBe(at(xml, 's_s').x);
    expect(send.x).toBeLessThan(recv.x - 400);
    expect(recv.x + recv.w / 2).toBe(notify.x + notify.w / 2);
    expect(at(xml, 'c_e').x).toBe(at(xml, 's_e').x);
    expect(startGap(xml)).toBeLessThan(80);
  });

  it('keeps the start of the pools of seeds 11, 44, 92, 116 and 134 within one column of the left edge', async () => {
    for (const seed of [11, 44, 92, 116, 134]) {
      const { xml } = await renderCase(corpusGraph(seed));
      expect(startGap(xml), `seed ${seed}`).toBeLessThan(80);
    }
  });
});

