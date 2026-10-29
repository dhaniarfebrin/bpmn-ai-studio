// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { layoutQuality } from '../layoutQuality';
import { polishLayout } from '../polishLayout';

type Pt = { x: number; y: number };
type Box = { x: number; y: number; width: number; height: number };

const NS =
  'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';
const shape = (id: string, b: Box) =>
  `<bpmndi:BPMNShape id="S_${id}" bpmnElement="${id}"><dc:Bounds x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" /></bpmndi:BPMNShape>`;
const edge = (id: string, pts: Pt[]) =>
  `<bpmndi:BPMNEdge id="E_${id}" bpmnElement="${id}">${pts.map((p) => `<di:waypoint x="${p.x}" y="${p.y}" />`).join('')}</bpmndi:BPMNEdge>`;
const diagram = (process: string, di: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions ${NS} id="D" targetNamespace="x"><bpmn:process id="P" isExecutable="false">${process}</bpmn:process><bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="P">${di}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;

const T = { x: 100, y: 100, width: 100, height: 80 };
const U = { x: 300, y: 300, width: 100, height: 80 };
const tasks = '<bpmn:task id="t" /><bpmn:task id="u" /><bpmn:sequenceFlow id="f" sourceRef="t" targetRef="u" />';
// The flow leaves t by its bottom and turns right below it.
const flowDown = edge('f', [{ x: 150, y: 180 }, { x: 150, y: 340 }, { x: 300, y: 340 }]);

const flat = (xml: string) => xml.replace(/>\s+</g, '><');
const boundsOf = (xml: string, id: string) => {
  const m = new RegExp(`bpmnElement="${id}"><dc:Bounds x="([\\d.-]+)" y="([\\d.-]+)"`).exec(flat(xml));
  return m ? { x: Number(m[1]), y: Number(m[2]) } : undefined;
};

describe('polishLayout artifacts', () => {
  it('moves a data object that a flow runs through and keeps its association straight', async () => {
    const xml = diagram(
      `${tasks}<bpmn:dataObjectReference id="d" dataObjectRef="DO" /><bpmn:dataObject id="DO" /><bpmn:association id="a" sourceRef="t" targetRef="d" />`,
      shape('t', T) + shape('u', U) + shape('d', { x: 132, y: 200, width: 36, height: 50 }) + flowDown + edge('a', [{ x: 150, y: 180 }, { x: 150, y: 200 }]),
    );
    expect((await layoutQuality(xml)).hard.edgeThroughShape).toBe(1);
    const polished = await polishLayout(xml);
    const q = await layoutQuality(polished);
    expect(q.defects).toEqual([]);
    // Slid left on the same side of the step, clear of the flow.
    expect(boundsOf(polished, 'd')).toEqual({ x: 104, y: 200 });
  });

  it('straightens a slanted annotation association without moving the annotation', async () => {
    const xml = diagram(
      `<bpmn:task id="t" /><bpmn:textAnnotation id="n"><bpmn:text>Note</bpmn:text></bpmn:textAnnotation><bpmn:association id="a" sourceRef="n" targetRef="t" />`,
      shape('t', T) + shape('n', { x: 120, y: 200, width: 140, height: 48 }) + edge('a', [{ x: 190, y: 200 }, { x: 150, y: 180 }]),
    );
    expect((await layoutQuality(xml)).hard.diagonalSegment).toBe(1);
    const polished = await polishLayout(xml);
    expect((await layoutQuality(polished)).defects).toEqual([]);
    expect(boundsOf(polished, 'n')).toEqual({ x: 120, y: 200 });
    expect(flat(polished)).toContain('<di:waypoint x="160" y="200" /><di:waypoint x="160" y="180" />');
  });

  it('leaves a well-placed artifact alone', async () => {
    const xml = diagram(
      `${tasks}<bpmn:textAnnotation id="n"><bpmn:text>Note</bpmn:text></bpmn:textAnnotation><bpmn:association id="a" sourceRef="n" targetRef="t" />`,
      shape('t', T) + shape('u', U) + shape('n', { x: 80, y: 20, width: 140, height: 48 }) + flowDown + edge('a', [{ x: 150, y: 68 }, { x: 150, y: 100 }]),
    );
    const polished = await polishLayout(xml);
    expect(boundsOf(polished, 'n')).toEqual({ x: 80, y: 20 });
    expect(flat(polished)).toContain('<di:waypoint x="150" y="68" /><di:waypoint x="150" y="100" />');
  });
});
