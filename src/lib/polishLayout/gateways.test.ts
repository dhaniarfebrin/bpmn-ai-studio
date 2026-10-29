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

  it('keeps both flows as they were when the Z would cross a shape', async () => {
    const wall = shape('w', { x: 500, y: 350, width: 50, height: 60 });
    const xml = diagram(FAN_OUT.process + task('w'), FAN_OUT.di(wall));
    const [before, after] = [await routes(xml), await routes(await polishLayout(xml))];
    expect(after.get('fa')).toEqual(before.get('fa'));
    expect(after.get('fb')).toEqual(before.get('fb'));
  });

  it('keeps both flows as they were when the free vertex is already taken', async () => {
    // A third branch already leaves by the right vertex, so the Z would run along it.
    const third = task('tc') + flow('fc', 'g', 'tc');
    const di = FAN_OUT.di(shape('tc', { x: 600, y: 385, width: 100, height: 80 }) + edge('fc', [{ x: 450, y: 425 }, { x: 600, y: 425 }]));
    const xml = diagram(FAN_OUT.process + third, di);
    const [before, after] = [await routes(xml), await routes(await polishLayout(xml))];
    expect(after.get('fa')).toEqual(before.get('fa'));
    expect(after.get('fb')).toEqual(before.get('fb'));
  });
});
