// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { layoutQuality } from '../layoutQuality';
import { validateLayoutXml } from '../layoutValidate';
import { BpmnModdle } from 'bpmn-moddle';
import { polishLayout } from '../polishLayout';
import { readPlanes } from './model';
import { clearGrazingEdges } from './nudge';

const NS =
  'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';

// A detour from a to b runs along y=300, exactly through the bottom vertex of gateway g.
const xml = `<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions ${NS} id="D" targetNamespace="x"><bpmn:process id="P" isExecutable="false"><bpmn:task id="a" /><bpmn:task id="b" /><bpmn:parallelGateway id="g" /><bpmn:sequenceFlow id="f" sourceRef="a" targetRef="b" /></bpmn:process><bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="P"><bpmndi:BPMNShape id="S_a" bpmnElement="a"><dc:Bounds x="100" y="100" width="100" height="80" /></bpmndi:BPMNShape><bpmndi:BPMNShape id="S_b" bpmnElement="b"><dc:Bounds x="500" y="100" width="100" height="80" /></bpmndi:BPMNShape><bpmndi:BPMNShape id="S_g" bpmnElement="g"><dc:Bounds x="300" y="250" width="50" height="50" /></bpmndi:BPMNShape><bpmndi:BPMNEdge id="E_f" bpmnElement="f"><di:waypoint x="150" y="180" /><di:waypoint x="150" y="300" /><di:waypoint x="550" y="300" /><di:waypoint x="550" y="180" /></bpmndi:BPMNEdge></bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;

describe('polishLayout grazing edges', () => {
  it('moves the inner segment of a flow off a shape it grazes and keeps both ends', async () => {
    expect((await validateLayoutXml(xml)).issues.map((i) => i.code)).toEqual(['edge-through-shape']);
    const polished = await polishLayout(xml);
    expect((await validateLayoutXml(polished)).issues).toEqual([]);
    expect((await layoutQuality(polished)).defects).toEqual([]);
    const [plane] = readPlanes((await new BpmnModdle().fromXML(xml)).rootElement);
    clearGrazingEdges(plane);
    expect(plane.edges[0].pts).toEqual([{ x: 150, y: 180 }, { x: 150, y: 310 }, { x: 550, y: 310 }, { x: 550, y: 180 }]);
  });
});
