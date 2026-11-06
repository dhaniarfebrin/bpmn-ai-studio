import { beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadBlob } from '@/lib/download';
import { saveDmn, clearDmn } from '@/lib/dmn/dmnStorage';
import { extractDecisions } from '@/lib/dmn/dmnEmbed';
import { exportBpmn } from './canvasExport';

vi.mock('@/lib/download', () => ({ downloadBlob: vi.fn() }));

const DEFS = 'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';
const xmlWith = (edge: string) => `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${DEFS} id="D">
  <bpmn:process id="P"><bpmn:startEvent id="S" /><bpmn:endEvent id="E" /><bpmn:sequenceFlow id="F" sourceRef="S" targetRef="E" /></bpmn:process>
  <bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="P">
    <bpmndi:BPMNShape id="SS" bpmnElement="S"><dc:Bounds x="0" y="0" width="36" height="36" /></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="SE" bpmnElement="E"><dc:Bounds x="200" y="0" width="36" height="36" /></bpmndi:BPMNShape>
    ${edge}
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;

const exported = async (xml: string) => {
  const modeler = { saveXML: vi.fn(async () => ({ xml })), saveSVG: vi.fn() };
  await exportBpmn(modeler);
  const blob = vi.mocked(downloadBlob).mock.calls[0][0];
  return blob.text();
};

beforeEach(() => {
  vi.mocked(downloadBlob).mockClear();
  clearDmn();
});

describe('exportBpmn', () => {
  it('writes waypoints into an edge the canvas left bare', async () => {
    const out = await exported(xmlWith('<bpmndi:BPMNEdge id="EF" bpmnElement="F" />'));
    expect(out.match(/<di:waypoint /g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('downloads valid XML unchanged', async () => {
    const xml = xmlWith('<bpmndi:BPMNEdge id="EF" bpmnElement="F"><di:waypoint x="36" y="18" /><di:waypoint x="200" y="18" /></bpmndi:BPMNEdge>');
    expect(await exported(xml)).toBe(xml);
  });

  it('carries the stored decisions inside the file', async () => {
    const dmn = '<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" id="d"><decision id="x" name="x" /></definitions>';
    saveDmn(dmn, 'none');
    const out = await exported(xmlWith('<bpmndi:BPMNEdge id="EF" bpmnElement="F"><di:waypoint x="36" y="18" /><di:waypoint x="200" y="18" /></bpmndi:BPMNEdge>'));
    expect(extractDecisions(out)).toBe(dmn);
  });

  it('does not carry on decisions that were deleted since the file was imported', async () => {
    const dmn = '<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" id="d"><decision id="x" name="x" /></definitions>';
    const edge = '<bpmndi:BPMNEdge id="EF" bpmnElement="F"><di:waypoint x="36" y="18" /><di:waypoint x="200" y="18" /></bpmndi:BPMNEdge>';
    saveDmn(dmn, 'none');
    const withCopy = await exported(xmlWith(edge));
    vi.mocked(downloadBlob).mockClear();
    clearDmn();
    expect(extractDecisions(await exported(withCopy))).toBeNull();
  });
});
