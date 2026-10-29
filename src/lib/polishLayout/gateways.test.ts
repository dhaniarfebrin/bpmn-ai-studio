// @vitest-environment node
import { BpmnModdle } from 'bpmn-moddle';
import { describe, expect, it } from 'vitest';
import { validateLayoutXml } from '../layoutValidate';
import { polishLayout } from '../polishLayout';

type Pt = { x: number; y: number };
type Box = { x: number; y: number; width: number; height: number };
type Loose = Record<string, unknown>;

const NS =
  'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';
const shape = (id: string, b: Box) =>
  `<bpmndi:BPMNShape id="S_${id}" bpmnElement="${id}"><dc:Bounds x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" /></bpmndi:BPMNShape>`;
const edge = (id: string, pts: Pt[]) =>
  `<bpmndi:BPMNEdge id="E_${id}" bpmnElement="${id}">${pts.map((p) => `<di:waypoint x="${p.x}" y="${p.y}" />`).join('')}</bpmndi:BPMNEdge>`;
const flow = (id: string, from: string, to: string) => `<bpmn:sequenceFlow id="${id}" sourceRef="${from}" targetRef="${to}" />`;
const task = (id: string) => `<bpmn:task id="${id}" />`;
const diagram = (process: string, di: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions ${NS} id="D" targetNamespace="x"><bpmn:process id="P" isExecutable="false">${process}</bpmn:process><bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="P">${di}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;

async function routes(xml: string): Promise<Map<string, Pt[]>> {
  const { rootElement } = await new BpmnModdle().fromXML(xml);
  const out = new Map<string, Pt[]>();
  for (const diagramEl of (rootElement as Loose).diagrams as Loose[]) {
    for (const pe of (diagramEl.plane as Loose).planeElement as Loose[]) {
      if (pe.$type === 'bpmndi:BPMNEdge') {
        out.set(((pe.bpmnElement as Loose).id as string), (pe.waypoint as Loose[]).map((w) => ({ x: w.x as number, y: w.y as number })));
      }
    }
  }
  return out;
}

// Both sources are below the gateway, so both flows arrive by its bottom vertex; the left vertex is free.
const FAN_IN = {
  process: task('a') + task('b') + task('out') + '<bpmn:exclusiveGateway id="j" />' + flow('fa', 'a', 'j') + flow('fb', 'b', 'j') + flow('fo', 'j', 'out'),
  di: (extra = '') =>
    shape('a', { x: 100, y: 360, width: 100, height: 80 }) +
    shape('b', { x: 100, y: 520, width: 100, height: 80 }) +
    shape('j', { x: 400, y: 200, width: 50, height: 50 }) +
    shape('out', { x: 600, y: 185, width: 100, height: 80 }) +
    edge('fa', [{ x: 200, y: 400 }, { x: 425, y: 400 }, { x: 425, y: 250 }]) +
    edge('fb', [{ x: 200, y: 560 }, { x: 425, y: 560 }, { x: 425, y: 250 }]) +
    edge('fo', [{ x: 450, y: 225 }, { x: 600, y: 225 }]) +
    extra,
};

// Both targets are above the gateway, so both flows leave by its top vertex; the right vertex is free.
const FAN_OUT = {
  process:
    task('in') + task('ta') + task('tb') + '<bpmn:exclusiveGateway id="g" />' + flow('fi', 'in', 'g') + flow('fa', 'g', 'ta') + flow('fb', 'g', 'tb'),
  di: (extra = '') =>
    shape('in', { x: 150, y: 385, width: 100, height: 80 }) +
    shape('g', { x: 400, y: 400, width: 50, height: 50 }) +
    shape('ta', { x: 600, y: 300, width: 100, height: 80 }) +
    shape('tb', { x: 600, y: 100, width: 100, height: 80 }) +
    edge('fi', [{ x: 250, y: 425 }, { x: 400, y: 425 }]) +
    edge('fa', [{ x: 425, y: 400 }, { x: 425, y: 340 }, { x: 600, y: 340 }]) +
    edge('fb', [{ x: 425, y: 400 }, { x: 425, y: 140 }, { x: 600, y: 140 }]) +
    extra,
};

describe('gateway branches that already share a top or bottom vertex', () => {
  it('lets the nearer incoming flow arrive by the free left vertex over a Z', async () => {
    const xml = diagram(FAN_IN.process, FAN_IN.di());
    const polished = await polishLayout(xml);
    const r = await routes(polished);
    expect(r.get('fa')).toEqual([{ x: 200, y: 400 }, { x: 300, y: 400 }, { x: 300, y: 225 }, { x: 400, y: 225 }]);
    expect(r.get('fb')).toEqual((await routes(xml)).get('fb'));
    expect((await validateLayoutXml(polished)).issues).toEqual([]);
    expect(await polishLayout(polished)).toBe(polished);
  });

  it('lets the nearer outgoing flow leave by the free right vertex over a Z', async () => {
    const xml = diagram(FAN_OUT.process, FAN_OUT.di());
    const polished = await polishLayout(xml);
    const r = await routes(polished);
    expect(r.get('fa')).toEqual([{ x: 450, y: 425 }, { x: 525, y: 425 }, { x: 525, y: 340 }, { x: 600, y: 340 }]);
    expect(r.get('fb')).toEqual((await routes(xml)).get('fb'));
    expect((await validateLayoutXml(polished)).issues).toEqual([]);
    expect(await polishLayout(polished)).toBe(polished);
  });

  it('docks the farther branch beside the top vertex instead when the Z would cross a shape', async () => {
    const wall = shape('w', { x: 500, y: 350, width: 50, height: 60 });
    const xml = diagram(FAN_OUT.process + task('w'), FAN_OUT.di(wall));
    const after = await routes(await polishLayout(xml));
    expect(after.get('fb')).toEqual([{ x: 413, y: 412 }, { x: 413, y: 140 }, { x: 600, y: 140 }]);
    // fa no longer runs 12 px beside fb (separate.ts): it leaves by the right vertex, under the wall.
    expect(after.get('fa')).toEqual([{ x: 450, y: 425 }, { x: 575, y: 425 }, { x: 575, y: 340 }, { x: 600, y: 340 }]);
  });

  it('docks beside the top vertex when the right vertex is taken, and leaves that third branch alone', async () => {
    // A third branch already leaves by the right vertex, so the Z would run along it.
    const third = task('tc') + flow('fc', 'g', 'tc');
    const di = FAN_OUT.di(shape('tc', { x: 600, y: 385, width: 100, height: 80 }) + edge('fc', [{ x: 450, y: 425 }, { x: 600, y: 425 }]));
    const xml = diagram(FAN_OUT.process + third, di);
    const [before, after] = [await routes(xml), await routes(await polishLayout(xml))];
    expect(after.get('fc')).toEqual(before.get('fc'));
    expect(after.get('fa')).toEqual(before.get('fa'));
    expect(after.get('fb')![0]).not.toEqual(after.get('fa')![0]);
  });
});

// Every side of the gateway is taken, so the second branch docks beside the vertex, on the slanted edge.
const onDiamond = (p: Pt, g: Box) =>
  Math.abs(Math.abs(p.x - (g.x + g.width / 2)) / (g.width / 2) + Math.abs(p.y - (g.y + g.height / 2)) / (g.height / 2) - 1) < 0.02;

const FULL_OUT = {
  process:
    task('in') + task('tr') + task('t1') + task('t2') + '<bpmn:exclusiveGateway id="g" />' +
    flow('fi', 'in', 'g') + flow('fr', 'g', 'tr') + flow('f1', 'g', 't1') + flow('f2', 'g', 't2'),
  di: () =>
    shape('in', { x: 200, y: 185, width: 100, height: 80 }) +
    shape('g', { x: 400, y: 200, width: 50, height: 50 }) +
    shape('tr', { x: 600, y: 185, width: 100, height: 80 }) +
    shape('t1', { x: 600, y: 340, width: 100, height: 80 }) +
    shape('t2', { x: 600, y: 500, width: 100, height: 80 }) +
    edge('fi', [{ x: 300, y: 225 }, { x: 400, y: 225 }]) +
    edge('fr', [{ x: 450, y: 225 }, { x: 600, y: 225 }]) +
    edge('f1', [{ x: 425, y: 250 }, { x: 425, y: 380 }, { x: 600, y: 380 }]) +
    edge('f2', [{ x: 425, y: 250 }, { x: 425, y: 540 }, { x: 600, y: 540 }]),
};

const FULL_IN = {
  process:
    task('c') + task('a') + task('b') + task('d') + '<bpmn:exclusiveGateway id="g" />' +
    flow('fc', 'c', 'g') + flow('fa', 'a', 'g') + flow('fb', 'b', 'g') + flow('fd', 'g', 'd'),
  di: () =>
    shape('c', { x: 100, y: 385, width: 100, height: 80 }) +
    shape('a', { x: 100, y: 300, width: 100, height: 80 }) +
    shape('b', { x: 100, y: 100, width: 100, height: 80 }) +
    shape('g', { x: 400, y: 400, width: 50, height: 50 }) +
    shape('d', { x: 600, y: 385, width: 100, height: 80 }) +
    edge('fc', [{ x: 200, y: 425 }, { x: 400, y: 425 }]) +
    edge('fa', [{ x: 200, y: 340 }, { x: 425, y: 340 }, { x: 425, y: 400 }]) +
    edge('fb', [{ x: 200, y: 140 }, { x: 425, y: 140 }, { x: 425, y: 400 }]) +
    edge('fd', [{ x: 450, y: 425 }, { x: 600, y: 425 }]),
};

describe('gateway branches when no vertex is left', () => {
  it('docks the farther outgoing branch beside the bottom vertex, clear of the nearer one', async () => {
    const xml = diagram(FULL_OUT.process, FULL_OUT.di());
    const polished = await polishLayout(xml);
    const [before, after] = [await routes(xml), await routes(polished)];
    const g = { x: 400, y: 200, width: 50, height: 50 };
    expect(after.get('f1')).toEqual(before.get('f1'));
    expect(after.get('fr')).toEqual(before.get('fr'));
    expect(after.get('f2')).toEqual([{ x: 413, y: 238 }, { x: 413, y: 540 }, { x: 600, y: 540 }]);
    expect(onDiamond(after.get('f2')![0], g)).toBe(true);
    expect((await validateLayoutXml(polished)).issues).toEqual([]);
    expect(await polishLayout(polished)).toBe(polished);
  });

  it('docks the farther incoming branch beside the top vertex', async () => {
    const xml = diagram(FULL_IN.process, FULL_IN.di());
    const polished = await polishLayout(xml);
    const [before, after] = [await routes(xml), await routes(polished)];
    const g = { x: 400, y: 400, width: 50, height: 50 };
    expect(after.get('fa')).toEqual(before.get('fa'));
    expect(after.get('fb')).toEqual([{ x: 200, y: 140 }, { x: 437, y: 140 }, { x: 437, y: 412 }]);
    expect(onDiamond(after.get('fb')!.at(-1)!, g)).toBe(true);
    expect((await validateLayoutXml(polished)).issues).toEqual([]);
    expect(await polishLayout(polished)).toBe(polished);
  });
});

// Like the invoice template's last decision: both targets sit above and right of the gateway and
// every L or Z into their left side would run on a flow that already arrives there.
const NO_NEW_ROUTE = {
  process:
    task('in') + task('x') + task('ta') + task('tb') + '<bpmn:exclusiveGateway id="g" />' +
    flow('fi', 'in', 'g') + flow('fa', 'g', 'ta') + flow('fb', 'g', 'tb') + flow('fx1', 'x', 'ta') + flow('fx2', 'x', 'tb'),
  di: () =>
    shape('in', { x: 150, y: 385, width: 100, height: 80 }) +
    shape('x', { x: 150, y: 180, width: 100, height: 80 }) +
    shape('g', { x: 400, y: 400, width: 50, height: 50 }) +
    shape('ta', { x: 550, y: 200, width: 100, height: 80 }) +
    shape('tb', { x: 550, y: 40, width: 100, height: 80 }) +
    edge('fi', [{ x: 250, y: 425 }, { x: 400, y: 425 }]) +
    edge('fa', [{ x: 450, y: 425 }, { x: 600, y: 425 }, { x: 600, y: 280 }]) +
    edge('fb', [{ x: 450, y: 425 }, { x: 680, y: 425 }, { x: 680, y: 140 }, { x: 630, y: 140 }, { x: 630, y: 120 }]) +
    edge('fx1', [{ x: 250, y: 240 }, { x: 550, y: 240 }]) +
    edge('fx2', [{ x: 200, y: 180 }, { x: 200, y: 80 }, { x: 550, y: 80 }]),
};

describe('gateway branches with no free route to the target', () => {
  it('keeps the farther branch on its route and moves only its first segment beside the other', async () => {
    const xml = diagram(NO_NEW_ROUTE.process, NO_NEW_ROUTE.di());
    const polished = await polishLayout(xml);
    const after = await routes(polished);
    expect(after.get('fb')).toEqual([{ x: 438, y: 437 }, { x: 680, y: 437 }, { x: 680, y: 140 }, { x: 630, y: 140 }, { x: 630, y: 120 }]);
    // fa no longer runs 12 px beside fb (separate.ts): it leaves by the free top vertex.
    expect(after.get('fa')).toEqual([{ x: 425, y: 400 }, { x: 425, y: 305 }, { x: 600, y: 305 }, { x: 600, y: 280 }]);
    expect(onDiamond(after.get('fb')![0], { x: 400, y: 400, width: 50, height: 50 })).toBe(true);
    expect((await validateLayoutXml(polished)).issues).toEqual([]);
    expect(await polishLayout(polished)).toBe(polished);
  });
});
