// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { layoutQuality } from '../layoutQuality';
import { polishLayout } from '../polishLayout';

const NS =
  'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';

// The name of flow f sits right on its own line.
const xml = `<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions ${NS} id="D" targetNamespace="x"><bpmn:process id="P" isExecutable="false"><bpmn:task id="a" /><bpmn:task id="b" /><bpmn:sequenceFlow id="f" name="Invoice" sourceRef="a" targetRef="b" /></bpmn:process><bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="P"><bpmndi:BPMNShape id="S_a" bpmnElement="a"><dc:Bounds x="100" y="100" width="100" height="80" /></bpmndi:BPMNShape><bpmndi:BPMNShape id="S_b" bpmnElement="b"><dc:Bounds x="400" y="300" width="100" height="80" /></bpmndi:BPMNShape><bpmndi:BPMNEdge id="E_f" bpmnElement="f"><di:waypoint x="200" y="140" /><di:waypoint x="300" y="140" /><di:waypoint x="300" y="340" /><di:waypoint x="400" y="340" /><bpmndi:BPMNLabel><dc:Bounds x="280" y="233" width="40" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNEdge></bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;

describe('polishLayout flow names', () => {
  it('moves a flow name off a line to the first free spot beside its route', async () => {
    expect((await layoutQuality(xml)).soft.labelOverEdge).toBe(1);
    const polished = await polishLayout(xml);
    const q = await layoutQuality(polished);
    expect(q.soft.labelOverEdge).toBe(0);
    expect(q.defects).toEqual([]);
    // Above the first segment, the one that leaves a.
    expect(polished.replace(/>\s+</g, '><')).toMatch(/<bpmndi:BPMNLabel><dc:Bounds x="\d+" y="1[12]\d" width="\d+" height="\d+" \/><\/bpmndi:BPMNLabel>/);
  });
});
