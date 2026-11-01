// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { layoutQuality } from './layoutQuality';

const NS =
  'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';

const shape = (id: string, x: number, y: number, w = 100, h = 80) =>
  `<bpmndi:BPMNShape id="S_${id}" bpmnElement="${id}"><dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}" /></bpmndi:BPMNShape>`;
const edge = (id: string, pts: [number, number][], label = '') =>
  `<bpmndi:BPMNEdge id="E_${id}" bpmnElement="${id}">${pts.map(([x, y]) => `<di:waypoint x="${x}" y="${y}" />`).join('')}${label}</bpmndi:BPMNEdge>`;
const doc = (process: string, di: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions ${NS} id="D" targetNamespace="x"><bpmn:process id="P" isExecutable="false">${process}</bpmn:process><bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="P">${di}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;

describe('layoutQuality excursions', () => {
  const process = '<bpmn:task id="a" /><bpmn:task id="b" /><bpmn:sequenceFlow id="f" sourceRef="a" targetRef="b" />';

  it('counts a forward flow that loops far out of its row when a direct route is free', async () => {
    const loop = doc(process, shape('a', 100, 100) + shape('b', 400, 100) + edge('f', [[200, 140], [300, 140], [300, 20], [380, 20], [380, 140], [400, 140]]));
    expect((await layoutQuality(loop)).soft.excursions).toBe(1);
  });

  it('does not count a straight flow, nor a detour round a shape that blocks the direct route', async () => {
    const straight = doc(process, shape('a', 100, 100) + shape('b', 400, 100) + edge('f', [[200, 140], [400, 140]]));
    expect((await layoutQuality(straight)).soft.excursions).toBe(0);
    const blocked = doc(
      `${process}<bpmn:task id="c" />`,
      shape('a', 100, 100) + shape('b', 500, 100) + shape('c', 300, 100) + edge('f', [[200, 140], [250, 140], [250, 20], [450, 20], [450, 140], [500, 140]]),
    );
    expect((await layoutQuality(blocked)).soft.excursions).toBe(0);
  });
});

describe('layoutQuality branches', () => {
  const split = (names: [string, string], targets: [number, number]) =>
    doc(
      `<bpmn:exclusiveGateway id="g" /><bpmn:task id="a" /><bpmn:task id="b" />
       <bpmn:sequenceFlow id="fa" name="${names[0]}" sourceRef="g" targetRef="a" /><bpmn:sequenceFlow id="fb" name="${names[1]}" sourceRef="g" targetRef="b" />`,
      shape('g', 100, 200, 50, 50) +
        shape('a', 250, targets[0], 100, 80) +
        shape('b', 250, targets[1], 100, 80) +
        edge('fa', [[150, 225], [200, 225], [200, targets[0] + 40], [250, targets[0] + 40]]) +
        edge('fb', [[150, 225], [200, 225], [200, targets[1] + 40], [250, targets[1] + 40]]),
    );

  it('counts a main branch that is not on the split row, and another branch that goes up', async () => {
    // "Yes" below the row, "No" above it.
    const q = await layoutQuality(split(['Yes', 'No'], [300, 60]));
    expect(q.soft.mainBranchBent).toBe(1);
    expect(q.soft.negativeUp).toBe(1);
  });

  it('is quiet when the main branch is straight and the other goes down', async () => {
    const q = await layoutQuality(split(['Yes', 'No'], [185, 300]));
    expect(q.soft.mainBranchBent).toBe(0);
    expect(q.soft.negativeUp).toBe(0);
  });

  it('does not judge a split whose flows give no signal', async () => {
    const q = await layoutQuality(split(['Express', 'Standard'], [300, 60]));
    expect(q.soft.mainBranchBent).toBe(0);
    expect(q.soft.negativeUp).toBe(0);
  });
});

describe('layoutQuality labelOutsideContainer', () => {
  it('counts a shape label that is not inside its pool', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions ${NS} id="D" targetNamespace="x"><bpmn:collaboration id="C"><bpmn:participant id="Pool" processRef="P" /></bpmn:collaboration><bpmn:process id="P" isExecutable="false"><bpmn:endEvent id="e" name="Order cancelled" /></bpmn:process><bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="C"><bpmndi:BPMNShape id="S_pool" bpmnElement="Pool" isHorizontal="true"><dc:Bounds x="0" y="0" width="200" height="200" /></bpmndi:BPMNShape><bpmndi:BPMNShape id="S_e" bpmnElement="e"><dc:Bounds x="150" y="100" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="LABEL_X" y="140" width="90" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape></bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;
    expect((await layoutQuality(xml.replace('LABEL_X', '130'))).soft.labelOutsideContainer).toBe(1);
    expect((await layoutQuality(xml.replace('LABEL_X', '100'))).soft.labelOutsideContainer).toBe(0);
  });
});
